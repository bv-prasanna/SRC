import {Router} from "express";
import {scrypt as scryptCb,randomBytes,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import type {Pool} from "pg";
import {z} from "zod";
import nodemailer from "nodemailer";
import {digestToken,requireAuthenticated,requireRole} from "./access.js";
import {issueJwt,newJti,JWT_MAX_AGE_SECONDS} from "./jwt.js";
import {writeAuditEvent} from "./audit.js";
const scrypt=promisify(scryptCb);
const credentials=z.object({email:z.string().email().max(254).transform(v=>v.toLowerCase()),password:z.string().min(12).max(128)}).strict();
const emailInput=z.object({email:z.string().email().max(254).transform(v=>v.toLowerCase())});
const verifyInput=z.object({token:z.string().regex(/^[a-f0-9]{64}$/)});
const mailReady=()=>!!((process.env.RESEND_API_KEY&&process.env.RESEND_FROM)||(process.env.SMTP_HOST&&process.env.SMTP_FROM))&&!!process.env.APP_PUBLIC_URL;
async function sendVerification(email:string,token:string){
 const rawBase=process.env.APP_PUBLIC_URL||"";const base=rawBase.endsWith("/")?rawBase.slice(0,-1):rawBase;
 const verifyLink=base+"/verify-email.html?token="+encodeURIComponent(token);
 const message={subject:"Verify your SRC account",text:"Verify your SRC email address using this one-time link (valid for 24 hours): "+verifyLink+"\\nIf you did not create this account, ignore this message."};
 if(process.env.RESEND_API_KEY&&process.env.RESEND_FROM){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch("https://api.resend.com/emails",{method:"POST",signal:controller.signal,
    headers:{"Authorization":"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"src-email-verification-"+digestToken(token)},
    body:JSON.stringify({from:process.env.RESEND_FROM,to:[email],subject:message.subject,text:message.text})});
   if(!response.ok)throw Error("Verification email provider rejected message");
   return;
  }finally{clearTimeout(timer)}
 }
 const port=Number(process.env.SMTP_PORT||587),transporter=nodemailer.createTransport({
  host:process.env.SMTP_HOST,port,secure:port===465,
  auth:process.env.SMTP_USER&&process.env.SMTP_PASS?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined,
  connectionTimeout:12000,greetingTimeout:12000,socketTimeout:12000
 });
 await transporter.sendMail({from:process.env.SMTP_FROM,to:email,subject:message.subject,text:message.text});
}
export async function hashPassword(password:string){const salt=randomBytes(16);const key=await scrypt(password,salt,64) as Buffer;return "scrypt:"+salt.toString("hex")+":"+key.toString("hex")}
export async function verifyPassword(password:string,stored:string){
 try{
  const [algorithm,salt,hash]=stored.split(":");
  if(algorithm!=="scrypt"||!/^[a-f0-9]{32}$/.test(salt)||!/^[a-f0-9]{128}$/.test(hash))return false;
  const key=await scrypt(password,Buffer.from(salt,"hex"),64) as Buffer;
  const expected=Buffer.from(hash,"hex");
  return timingSafeEqual(key,expected);
 }catch{return false}
}
export function identityRouter(db:Pool){
 const r=Router(),auth=requireAuthenticated(db);
 r.post("/api/auth/register",async(req,res)=>{
  const v=credentials.safeParse(req.body);if(!v.success){res.status(400).json({error:"Invalid registration"});return}
  if(!mailReady()){res.status(503).json({error:"Account verification email is not configured"});return}
  let client;
  try{
   client=await db.connect();await client.query("BEGIN");
   const hash=await hashPassword(v.data.password);
   const user=await client.query("INSERT INTO app_users(email,password_hash,role,email_verified_at) VALUES($1,$2,'CUSTOMER',NULL) RETURNING id",[v.data.email,hash]);
   const token=randomBytes(32).toString("hex"),tokenHash=digestToken(token);
   await client.query("INSERT INTO email_verification_tokens(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",[tokenHash,user.rows[0].id]);
   await writeAuditEvent(client,{actorUserId:user.rows[0].id,action:"account.registered",targetType:"user",targetId:user.rows[0].id});
   await client.query("COMMIT");
   try{await sendVerification(v.data.email,token)}
   catch{
    await db.query("DELETE FROM email_verification_tokens WHERE token_hash=$1",[tokenHash]);
    await db.query("DELETE FROM app_users WHERE id=$1 AND email_verified_at IS NULL",[user.rows[0].id]);
    res.status(503).json({error:"Verification email could not be sent. Please retry registration."});return;
   }
   res.status(201).json({message:"Account created. Verify your email before signing in."});
  }catch(e){
   if(client)await client.query("ROLLBACK").catch(()=>{});
   res.status(409).json({error:"Account already exists or registration unavailable"});
  }finally{client?.release()}
 });
 r.post("/api/auth/email/verify",async(req,res)=>{
  const v=verifyInput.safeParse(req.body);if(!v.success){res.status(400).json({error:"Invalid or expired verification link"});return}
  let client;
  try{
   client=await db.connect();await client.query("BEGIN");
   const token=await client.query("SELECT user_id FROM email_verification_tokens WHERE token_hash=$1 AND expires_at>now() AND used_at IS NULL FOR UPDATE",[digestToken(v.data.token)]);
   if(!token.rowCount){await client.query("ROLLBACK");res.status(400).json({error:"Invalid or expired verification link"});return}
   await client.query("UPDATE app_users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1",[token.rows[0].user_id]);
   await client.query("UPDATE email_verification_tokens SET used_at=now() WHERE token_hash=$1",[digestToken(v.data.token)]);
   await writeAuditEvent(client,{actorUserId:token.rows[0].user_id,action:"account.email_verified",targetType:"user",targetId:token.rows[0].user_id});
   await client.query("COMMIT");res.json({message:"Email verified. You can now sign in."});
  }catch{if(client)await client.query("ROLLBACK").catch(()=>{});res.status(503).json({error:"Email verification unavailable"})}
  finally{client?.release()}
 });
 r.post("/api/auth/email/resend",async(req,res)=>{
  const v=emailInput.safeParse(req.body);if(!v.success){res.status(400).json({error:"Valid email required"});return}
  if(!mailReady()){res.status(503).json({error:"Account verification email is not configured"});return}
  try{
   const q=await db.query("SELECT id,email_verified_at FROM app_users WHERE email=$1 AND active=true",[v.data.email]);
   if(q.rowCount&&!q.rows[0].email_verified_at){
    const token=randomBytes(32).toString("hex"),hash=digestToken(token);
    await db.query("DELETE FROM email_verification_tokens WHERE user_id=$1",[q.rows[0].id]);
    await db.query("INSERT INTO email_verification_tokens(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",[hash,q.rows[0].id]);
    try{await sendVerification(v.data.email,token)}catch{await db.query("DELETE FROM email_verification_tokens WHERE token_hash=$1",[hash]);throw Error("MAIL_SEND_FAILED")}
   }
   res.json({message:"If the account requires verification, instructions will be emailed."});
  }catch{res.status(503).json({error:"Verification email temporarily unavailable"})}
 });
 r.post("/api/auth/login",async(req,res)=>{
  const v=credentials.safeParse(req.body);if(!v.success){res.status(401).json({error:"Invalid credentials"});return}
  try{
   const q=await db.query("SELECT id,email,role,password_hash,email_verified_at,mfa_enabled FROM app_users WHERE email=$1 AND active=true",[v.data.email]);
   const u=q.rows[0];
   if(!u||!await verifyPassword(v.data.password,u.password_hash)){await db.query("INSERT INTO security_audit_events(actor_user_id,action,target_type,metadata) VALUES(NULL,'auth.login_failed','authentication',jsonb_build_object('reasonCode','INVALID_CREDENTIALS'))");res.status(401).json({error:"Invalid credentials"});return}
   if(!u.email_verified_at){await db.query("INSERT INTO security_audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'auth.login_blocked_unverified','user',$1,'{}'::jsonb)",[u.id]);res.status(403).json({error:"Verify your email before signing in",code:"EMAIL_VERIFICATION_REQUIRED"});return}
   if(["ADMIN","SUPER_ADMIN"].includes(u.role)){
    if(!u.mfa_enabled&&process.env.SRC_ADMIN_MFA_REQUIRED==="true"){res.status(403).json({error:"Administrator MFA enrollment is required before sign-in",code:"MFA_ENROLLMENT_REQUIRED"});return}
    if(u.mfa_enabled){
     const challenge=randomBytes(32).toString("hex");
     await db.query("INSERT INTO mfa_login_challenges(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '5 minutes')",[digestToken(challenge),u.id]);
     await db.query("INSERT INTO security_audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'security.mfa_challenge_issued','user',$1,'{}'::jsonb)",[u.id]);
     res.setHeader("Cache-Control","no-store");res.json({mfaRequired:true,challengeToken:challenge,expiresInSeconds:300});return;
    }
   }
   const jti=newJti(),token=issueJwt(Number(u.id),jti);
   await db.query("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '12 hours')",[digestToken(jti),u.id]);
   await db.query("INSERT INTO security_audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'auth.login_succeeded','user',$1,'{}'::jsonb)",[u.id]);
   res.setHeader("Cache-Control","no-store");
   res.json({token,tokenType:"Bearer",expiresInSeconds:JWT_MAX_AGE_SECONDS,user:{id:u.id,email:u.email,role:u.role}});
  }catch{res.status(503).json({error:"Login unavailable"})}
 });
 r.get("/api/auth/me",auth,(_req,res)=>{res.setHeader("Cache-Control","no-store");res.json({user:res.locals.user})});
 r.post("/api/auth/logout",auth,async(_req,res)=>{
  try{
   await db.query("DELETE FROM user_sessions WHERE token_hash=$1",[digestToken(res.locals.jwtJti)]);
   await db.query("INSERT INTO security_audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'auth.logout','user',$1,'{}'::jsonb)",[res.locals.user.id]);
   res.status(204).end()
  }catch{res.status(503).json({error:"Logout unavailable"})}
 });
 r.get("/api/admin/users",requireRole(db,["ADMIN"]),async(_req,res)=>{
  try{res.setHeader("Cache-Control","no-store");res.json((await db.query("SELECT id,email,role,active,email_verified_at,created_at FROM app_users ORDER BY id DESC LIMIT 500")).rows)}
  catch{res.status(503).json({error:"Users unavailable"})}
 });
 return r;
}
