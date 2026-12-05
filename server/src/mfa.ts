import {Router,type RequestHandler} from "express";
import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {Pool} from "pg";
import {z} from "zod";
import {digestToken,requireAuthenticated,requireRole} from "./access.js";
import {writeAuditEvent} from "./audit.js";
import {issueJwt,newJti,JWT_MAX_AGE_SECONDS} from "./jwt.js";

export function mfaEncryptionConfigured(){return /^[a-f0-9]{64}$/i.test(process.env.SRC_MFA_ENCRYPTION_KEY||"")}
function encryptionKey(){
 const raw=process.env.SRC_MFA_ENCRYPTION_KEY||"";
 if(!/^[a-f0-9]{64}$/i.test(raw))throw Error("SRC_MFA_ENCRYPTION_KEY must be 32 random bytes encoded as 64 hex characters");
 return Buffer.from(raw,"hex");
}
function base32Encode(input:Buffer){
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,value=0,out="";
 for(const byte of input){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5}}
 if(bits)out+=alphabet[(value<<(5-bits))&31];
 return out;
}
function base32Decode(input:string){
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits=0,value=0;const out:number[]=[];
 for(const char of input.replace(/=+$/,"").toUpperCase()){
  const n=alphabet.indexOf(char);if(n<0)throw Error("INVALID_BASE32");
  value=(value<<5)|n;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}
 }
 return Buffer.from(out);
}
export function encryptMfaSecret(secret:string,userId:number){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",encryptionKey(),iv);
 cipher.setAAD(Buffer.from("src-admin-mfa:"+userId));
 const encrypted=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
 return [iv.toString("hex"),cipher.getAuthTag().toString("hex"),encrypted.toString("hex")].join(":");
}
export function decryptMfaSecret(value:string,userId:number){
 const [iv,tag,data]=value.split(":");
 if(!/^[a-f0-9]{24}$/.test(iv)||!/^[a-f0-9]{32}$/.test(tag)||!/^[a-f0-9]+$/.test(data))throw Error("INVALID_MFA_CIPHERTEXT");
 const decipher=createDecipheriv("aes-256-gcm",encryptionKey(),Buffer.from(iv,"hex"));
 decipher.setAAD(Buffer.from("src-admin-mfa:"+userId));
 decipher.setAuthTag(Buffer.from(tag,"hex"));
 return Buffer.concat([decipher.update(Buffer.from(data,"hex")),decipher.final()]).toString("utf8");
}
export function totpStep(secret:string,code:string,now=Date.now()):number|null{
 if(!/^\d{6}$/.test(code))return null;
 const key=base32Decode(secret),counter=Math.floor(now/30000);
 for(const step of [counter-1,counter,counter+1]){
  const msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(step));
  const h=createHmac("sha1",key).update(msg).digest(),offset=h[h.length-1]&15;
  const binary=((h[offset]&127)<<24)|((h[offset+1]&255)<<16)|((h[offset+2]&255)<<8)|(h[offset+3]&255);
  const expected=String(binary%1000000).padStart(6,"0");
  const a=Buffer.from(expected),b=Buffer.from(code);
  if(timingSafeEqual(a,b))return step;
 }
 return null;
}
export function requireRecentMfa(db:Pool):RequestHandler{
 const authenticated=requireAuthenticated(db);
 return (req,res,next)=>{
  if(process.env.SRC_ADMIN_MFA_REQUIRED!=="true"){next();return}
  authenticated(req,res,()=>{
   if(!["ADMIN","SUPER_ADMIN"].includes(res.locals.user?.role)){next();return}
   db.query("SELECT 1 FROM user_sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>now() AND step_up_at>now()-interval '10 minutes'",
    [digestToken(res.locals.jwtJti),res.locals.user.id])
    .then(q=>{if(q.rowCount)next();else res.status(403).json({error:"Recent authenticator verification required",code:"MFA_STEP_UP_REQUIRED"})})
    .catch(()=>res.status(503).json({error:"Step-up verification unavailable"}));
  });
 };
}
const confirmSchema=z.object({code:z.string().regex(/^\d{6}$/)});
const verifySchema=z.object({challengeToken:z.string().regex(/^[a-f0-9]{64}$/),code:z.string().min(6).max(32)});
export function mfaRouter(db:Pool){
 const r=Router(),admin=requireRole(db,["ADMIN"]),authenticated=requireAuthenticated(db);
 r.get("/api/auth/mfa/status",admin,async(_req,res)=>{
  try{
   const q=await db.query("SELECT u.mfa_enabled,(SELECT count(*)::int FROM user_mfa_recovery_codes c WHERE c.user_id=u.id AND c.used_at IS NULL) AS recovery_codes_remaining FROM app_users u WHERE u.id=$1 AND u.active=true",[res.locals.user.id]);
   if(!q.rowCount){res.status(404).json({error:"Administrator account not found"});return}
   res.setHeader("Cache-Control","no-store");res.json({enabled:q.rows[0].mfa_enabled===true,recoveryCodesRemaining:q.rows[0].recovery_codes_remaining});
  }catch{res.status(503).json({error:"MFA status unavailable"})}
 });
 r.post("/api/auth/mfa/enroll",admin,async(_req,res)=>{
  try{
   const secret=base32Encode(randomBytes(20)),encrypted=encryptMfaSecret(secret,Number(res.locals.user.id));
   await db.query("UPDATE app_users SET mfa_pending_secret_ciphertext=$1 WHERE id=$2",[encrypted,res.locals.user.id]);
   const issuer="SRC Enterprises",label=encodeURIComponent(res.locals.user.email);
   const uri="otpauth://totp/"+encodeURIComponent(issuer)+":"+label+"?secret="+secret+"&issuer="+encodeURIComponent(issuer)+"&algorithm=SHA1&digits=6&period=30";
   res.setHeader("Cache-Control","no-store");res.json({secret,otpauthUri:uri,message:"Add this account to an authenticator app, then confirm with the current six-digit code. The secret is shown only once."});
  }catch{res.status(503).json({error:"MFA enrollment unavailable"})}
 });
 r.post("/api/auth/mfa/confirm",authenticated,async(req,res)=>{
  const v=confirmSchema.safeParse(req.body);if(!v.success){res.status(400).json({error:"Invalid authenticator code"});return}
  const client=await db.connect().catch(()=>null);if(!client){res.status(503).json({error:"MFA storage unavailable"});return}
  try{
   await client.query("BEGIN");
   const q=await client.query("SELECT id,role,mfa_pending_secret_ciphertext FROM app_users WHERE id=$1 AND active=true FOR UPDATE",[res.locals.user.id]);
   const user=q.rows[0];if(!user||!["ADMIN","SUPER_ADMIN"].includes(user.role)||!user.mfa_pending_secret_ciphertext){await client.query("ROLLBACK");res.status(400).json({error:"Start MFA enrollment first"});return}
   const secret=decryptMfaSecret(user.mfa_pending_secret_ciphertext,Number(user.id)),step=totpStep(secret,v.data.code);
   if(step===null){await client.query("ROLLBACK");res.status(400).json({error:"Authenticator code is invalid or expired"});return}
   const codes=Array.from({length:10},()=>randomBytes(8).toString("hex").toUpperCase());
   await client.query("DELETE FROM user_mfa_recovery_codes WHERE user_id=$1",[user.id]);
   for(const code of codes)await client.query("INSERT INTO user_mfa_recovery_codes(user_id,code_hash) VALUES($1,$2)",[user.id,digestToken(code)]);
   await client.query("UPDATE app_users SET mfa_secret_ciphertext=mfa_pending_secret_ciphertext,mfa_pending_secret_ciphertext=NULL,mfa_enabled=true,mfa_last_used_step=$1 WHERE id=$2",[step,user.id]);
   // Enrollment is a privilege-boundary change: revoke all password-only sessions immediately.
   await client.query("DELETE FROM user_sessions WHERE user_id=$1",[user.id]);
   await writeAuditEvent(client,{actorUserId:user.id,action:"security.mfa_enabled",targetType:"user",targetId:user.id});
   await client.query("COMMIT");res.setHeader("Cache-Control","no-store");
   res.json({enabled:true,recoveryCodes:codes,message:"Save these recovery codes securely. They are shown once and each can be used only once."});
  }catch{await client.query("ROLLBACK").catch(()=>{});res.status(503).json({error:"MFA enrollment could not be completed"})}
  finally{client.release()}
 });
 r.post("/api/auth/mfa/verify",async(req,res)=>{
  const v=verifySchema.safeParse(req.body);if(!v.success){res.status(400).json({error:"Invalid MFA challenge"});return}
  const client=await db.connect().catch(()=>null);if(!client){res.status(503).json({error:"MFA service unavailable"});return}
  try{
   await client.query("BEGIN");
   const challenge=await client.query("SELECT user_id FROM mfa_login_challenges WHERE token_hash=$1 AND expires_at>now() FOR UPDATE",[digestToken(v.data.challengeToken)]);
   if(!challenge.rowCount){await client.query("ROLLBACK");res.status(401).json({error:"MFA challenge expired or invalid"});return}
   const q=await client.query("SELECT id,email,role,mfa_secret_ciphertext,mfa_last_used_step,mfa_enabled FROM app_users WHERE id=$1 AND active=true FOR UPDATE",[challenge.rows[0].user_id]);
   const user=q.rows[0];if(!user||!user.mfa_enabled||!user.mfa_secret_ciphertext){await client.query("ROLLBACK");res.status(401).json({error:"MFA is not configured"});return}
   let accepted=false,step:number|null=null;
   if(/^\d{6}$/.test(v.data.code)){
    step=totpStep(decryptMfaSecret(user.mfa_secret_ciphertext,Number(user.id)),v.data.code);
    accepted=step!==null&&step>Number(user.mfa_last_used_step||0);
   }else{
    const hash=digestToken(v.data.code.toUpperCase());
    const recovery=await client.query("SELECT id FROM user_mfa_recovery_codes WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL FOR UPDATE",[user.id,hash]);
    if(recovery.rowCount){await client.query("UPDATE user_mfa_recovery_codes SET used_at=now() WHERE id=$1",[recovery.rows[0].id]);accepted=true}
   }
   if(!accepted){await client.query("ROLLBACK");res.status(401).json({error:"Invalid or already-used authenticator code"});return}
   if(step!==null)await client.query("UPDATE app_users SET mfa_last_used_step=$1 WHERE id=$2",[step,user.id]);
   await client.query("DELETE FROM mfa_login_challenges WHERE token_hash=$1",[digestToken(v.data.challengeToken)]);
   const jti=newJti(),token=issueJwt(Number(user.id),jti);
   await client.query("INSERT INTO user_sessions(token_hash,user_id,expires_at,step_up_at) VALUES($1,$2,now()+interval '12 hours',CASE WHEN $3 IN ('ADMIN','SUPER_ADMIN') THEN now() ELSE NULL END)",[digestToken(jti),user.id,user.role]);
   await writeAuditEvent(client,{actorUserId:user.id,action:"security.mfa_login_succeeded",targetType:"user",targetId:user.id});
   await client.query("COMMIT");res.setHeader("Cache-Control","no-store");
   res.json({token,tokenType:"Bearer",expiresInSeconds:JWT_MAX_AGE_SECONDS,user:{id:user.id,email:user.email,role:user.role}});
  }catch{await client.query("ROLLBACK").catch(()=>{});res.status(503).json({error:"MFA verification unavailable"})}
  finally{client.release()}
 });
 r.post("/api/auth/mfa/recovery-codes/regenerate",admin,async(_req,res)=>{
  const client=await db.connect().catch(()=>null);if(!client){res.status(503).json({error:"MFA storage unavailable"});return}
  try{
   await client.query("BEGIN");
   const q=await client.query("SELECT id,mfa_enabled FROM app_users WHERE id=$1 AND active=true FOR UPDATE",[res.locals.user.id]);
   if(!q.rowCount||!q.rows[0].mfa_enabled){await client.query("ROLLBACK");res.status(403).json({error:"MFA must be enabled"});return}
   const codes=Array.from({length:10},()=>randomBytes(8).toString("hex").toUpperCase());
   await client.query("DELETE FROM user_mfa_recovery_codes WHERE user_id=$1",[res.locals.user.id]);
   for(const code of codes)await client.query("INSERT INTO user_mfa_recovery_codes(user_id,code_hash) VALUES($1,$2)",[res.locals.user.id,digestToken(code)]);
   await writeAuditEvent(client,{actorUserId:res.locals.user.id,action:"security.mfa_recovery_codes_regenerated",targetType:"user",targetId:res.locals.user.id});
   await client.query("COMMIT");res.setHeader("Cache-Control","no-store");
   res.json({recoveryCodes:codes,message:"Previous recovery codes are invalid. Save these new codes securely; they are shown once."});
  }catch{await client.query("ROLLBACK").catch(()=>{});res.status(503).json({error:"Recovery codes could not be regenerated"})}
  finally{client.release()}
 });
 r.post("/api/auth/mfa/step-up",admin,async(req,res)=>{
  const v=confirmSchema.safeParse(req.body);if(!v.success){res.status(400).json({error:"Invalid authenticator code"});return}
  const client=await db.connect().catch(()=>null);if(!client){res.status(503).json({error:"MFA storage unavailable"});return}
  try{
   await client.query("BEGIN");
   const q=await client.query("SELECT id,mfa_enabled,mfa_secret_ciphertext,mfa_last_used_step FROM app_users WHERE id=$1 AND active=true FOR UPDATE",[res.locals.user.id]);
   const user=q.rows[0];if(!user||!user.mfa_enabled||!user.mfa_secret_ciphertext){await client.query("ROLLBACK");res.status(403).json({error:"Administrator MFA is not enabled"});return}
   const step=totpStep(decryptMfaSecret(user.mfa_secret_ciphertext,Number(user.id)),v.data.code);
   if(step===null||step<=Number(user.mfa_last_used_step||0)){await client.query("ROLLBACK");res.status(401).json({error:"Authenticator code is invalid or already used"});return}
   await client.query("UPDATE app_users SET mfa_last_used_step=$1 WHERE id=$2",[step,user.id]);
   const session=await client.query("UPDATE user_sessions SET step_up_at=now() WHERE token_hash=$1 AND user_id=$2 AND expires_at>now() RETURNING token_hash",[digestToken(res.locals.jwtJti),user.id]);
   if(!session.rowCount){await client.query("ROLLBACK");res.status(401).json({error:"Session expired"});return}
   await writeAuditEvent(client,{actorUserId:user.id,action:"security.mfa_step_up",targetType:"user",targetId:user.id});
   await client.query("COMMIT");res.setHeader("Cache-Control","no-store");
   res.json({stepUpValidForSeconds:600,message:"Sensitive administrator actions are authorized for the next 10 minutes."});
  }catch{await client.query("ROLLBACK").catch(()=>{});res.status(503).json({error:"Step-up verification unavailable"})}
  finally{client.release()}
 });
 return r;
}
