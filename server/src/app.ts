import express from "express";
import cors from "cors";
import helmet from "helmet";
import {postgresRateLimit} from "./rate-limit.js";
import { z } from "zod";
import type { Pool } from "pg";
import { sectionsRouter } from "./sections.js";
import { schemeRouter } from "./schemes.js";
import { contentRouter } from "./content.js";
import { orderRouter } from "./orders.js";
import { inventoryRouter } from "./inventory.js";
import { identityRouter } from "./identity.js";
import { fulfillmentRouter } from "./fulfillment.js";
import { commerceRouter,paymentWebhook } from "./commerce.js";
import { agentsRouter } from "./agents.js";
import { recoveryRouter } from "./recovery.js";
import { paidOrdersRouter } from "./paidOrders.js";
import { workspacesRouter } from "./workspaces.js";
import { festivalRouter } from "./festival.js";
import { schemeManagementRouter } from "./scheme-management.js";
import {schemePaymentRouter,schemePaymentWebhook} from "./scheme-payments.js";
import {requireRole} from "./access.js";
import {billingRouter} from "./billing-admin.js";
import {panEncryptionConfigured} from "./pan-security.js";
import {staffAccessRouter} from "./staff-access.js";
import {schemeFollowupsRouter} from "./scheme-followups.js";
import {mfaRouter,mfaEncryptionConfigured,requireRecentMfa} from "./mfa.js";
export const catalogueSchema=z.object({name:z.string().trim().min(1).max(150),category:z.string().trim().min(1).max(100),description:z.string().max(1500).default(""),imageUrl:z.string().url().refine(s=>s.startsWith("https://")).optional().nullable(),demoVideoUrl:z.string().url().refine(s=>s.startsWith("https://")).optional().nullable(),published:z.boolean().default(false),fireworks:z.boolean().default(true),sectionSlug:z.string().regex(/^[a-z][a-z0-9-]{1,63}$/).default('crackers'),pricePaise:z.number().int().min(0).default(0)}).superRefine((p,ctx)=>{
 if(p.sectionSlug==="scheme")ctx.addIssue({code:"custom",message:"Scheme is not a merchandise catalogue",path:["sectionSlug"]});
 if(p.sectionSlug==="crackers"&&!p.fireworks)ctx.addIssue({code:"custom",message:"Crackers entries must be fireworks catalogue items",path:["fireworks"]});
 if(p.sectionSlug!=="crackers"&&p.fireworks)ctx.addIssue({code:"custom",message:"Standard goods must not be flagged as fireworks",path:["fireworks"]});
 if((p.name.endsWith("(DEMO)")||p.name.endsWith(" - Demo"))&&p.pricePaise>0)ctx.addIssue({code:"custom",message:"Demo placeholders cannot be priced as real goods",path:["pricePaise"]});
});
export function createApp(pool:Pick<Pool,"query">,config:{adminToken?:string;corsOrigin:string}){
 const app=express();app.disable("x-powered-by");app.set("trust proxy",process.env.TRUST_PROXY==="true"?1:false);app.use(helmet());app.use(cors({origin:config.corsOrigin.split(",").map(s=>s.trim())}));
 app.post("/api/payments/webhook",express.raw({type:"application/json",limit:"128kb"}),paymentWebhook(pool as Pool));
 app.post("/api/scheme/payments/webhook",express.raw({type:"application/json",limit:"128kb"}),schemePaymentWebhook(pool as Pool));
 app.post("/api/security/csp-report",postgresRateLimit(pool as Pool,{windowSeconds:60,limit:30,scope:"security.csp-report"}),express.json({type:["application/csp-report","application/reports+json","application/json"],limit:"16kb"}),async(req,res)=>{
  const origin=(value:unknown)=>{if(typeof value!=="string"||value.length>2048)return null;try{const u=new URL(value);return u.protocol==="https:"?u.origin:null}catch{return null}};
  const legacy=(req.body&&typeof req.body==="object"?(req.body as any)["csp-report"]:null);
  const reports=Array.isArray(req.body)?req.body:[legacy||req.body];
  try{
   for(const item of reports.slice(0,10)){
    const report=item?.body||item||{};
    const directive=String(report["effective-directive"]||report.effectiveDirective||report["violated-directive"]||"unknown").slice(0,160);
    const disposition=String(report.disposition||"report").slice(0,24);
    await pool.query("INSERT INTO security_csp_reports(document_origin,blocked_origin,violated_directive,disposition) VALUES($1,$2,$3,$4)",
     [origin(report["document-uri"]||report.documentURL),origin(report["blocked-uri"]||report.blockedURL),directive,disposition]);
   }
   res.status(204).end();
  }catch{res.status(503).end()}
 });
 app.use(express.json({limit:"100kb"}));
 const authLimiter=postgresRateLimit(pool as Pool,{windowSeconds:900,limit:8,scope:"auth"});
 app.use(["/api/auth/login","/api/auth/register","/api/auth/password/forgot","/api/auth/password/reset","/api/auth/email/resend","/api/auth/email/verify"],authLimiter);
 app.use(["/api/auth/mfa/enroll","/api/auth/mfa/confirm","/api/auth/mfa/verify","/api/auth/mfa/step-up","/api/auth/mfa/status"],postgresRateLimit(pool as Pool,{windowSeconds:900,limit:8,scope:"auth.mfa"}));
 // Separate shared buckets protect higher-cost and privilege-bearing operations across instances.
 const schemePaymentLimiter=postgresRateLimit(pool as Pool,{windowSeconds:900,limit:5,scope:"scheme.payment"});
 app.use("/api/scheme/payments",schemePaymentLimiter);
 const adminMutationLimiter=postgresRateLimit(pool as Pool,{windowSeconds:900,limit:30,scope:"admin.mutation"});
 app.use("/api/admin",adminMutationLimiter);
 const recentAdminMfa=requireRecentMfa(pool as Pool);
 app.use(["/api/admin","/api/billing","/api/staff","/api/agent"],(req,res,next)=>{if(["POST","PUT","PATCH","DELETE"].includes(req.method))recentAdminMfa(req,res,next);else next()});
 app.use("/api/staff",postgresRateLimit(pool as Pool,{windowSeconds:900,limit:40,scope:"staff.mutation"}));

 const admin=requireRole(pool as Pool,["ADMIN"]);

 app.use(mfaRouter(pool as Pool));app.use(identityRouter(pool as Pool));app.use(staffAccessRouter(pool as Pool));app.use(sectionsRouter(pool,admin));app.use(schemeRouter(pool,admin));app.use(contentRouter(pool,admin));app.use(orderRouter(pool as Pool,admin));app.use(inventoryRouter(pool as Pool,admin));app.use(fulfillmentRouter(pool as Pool,admin));app.use(agentsRouter(pool as Pool));app.use(recoveryRouter(pool as Pool));app.use(commerceRouter(pool as Pool));app.use(paidOrdersRouter(pool as Pool));app.use(workspacesRouter(pool as Pool));app.use(festivalRouter(pool as Pool));app.use(schemeManagementRouter(pool as Pool));app.use(schemeFollowupsRouter(pool as Pool));app.use(schemePaymentRouter(pool as Pool));app.use(billingRouter(pool as Pool));
 app.get("/health",(_req,res)=>res.json({status:"ok"}));
 app.get("/ready",async(_req,res)=>{
  try{
   const q=await pool.query("SELECT to_regclass('public.business_sections') IS NOT NULL AS sections, to_regclass('public.app_users') IS NOT NULL AS identity, to_regclass('public.user_staff_scopes') IS NOT NULL AS staff_scopes, to_regclass('public.src_scheme_plans') IS NOT NULL AS schemes, to_regclass('public.src_tax_rules') IS NOT NULL AS billing, to_regclass('public.operations_tasks') IS NOT NULL AS operations, to_regclass('public.security_audit_events') IS NOT NULL AS security_audit, to_regclass('public.src_rate_limit_buckets') IS NOT NULL AS rate_limits, to_regclass('public.email_verification_tokens') IS NOT NULL AS email_verification, to_regclass('public.mfa_login_challenges') IS NOT NULL AS mfa_challenges, to_regclass('public.user_mfa_recovery_codes') IS NOT NULL AS mfa_recovery, to_regclass('public.security_csp_reports') IS NOT NULL AS csp_reports, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_sessions' AND column_name='step_up_at') AS step_up_column, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='app_users' AND column_name='email_verified_at') AS email_verified_column, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='app_users' AND column_name='mfa_enabled') AS mfa_enabled_column, EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='festival_members' AND column_name='pan_ciphertext') AS scheme_kyc");
   const all=q.rows[0];
   if(!all||!Object.values(all).every(Boolean)){res.status(503).json({status:"schema_not_ready"});return}
   if(!panEncryptionConfigured()){res.status(503).json({status:"scheme_encryption_key_not_ready"});return}
   if(!mfaEncryptionConfigured()){res.status(503).json({status:"mfa_encryption_key_not_ready"});return}
   res.json({status:"ready"});
  }catch{res.status(503).json({status:"database_unavailable"})}
 });
 app.get("/api/catalog/products",async(_req,res)=>{try{const r=await pool.query("select id,name,category,description,image_url as \"imageUrl\",demo_video_url as \"demoVideoUrl\",published,fireworks,section_slug as \"sectionSlug\",price_paise as \"pricePaise\" from products where published=true order by name");res.json(r.rows)}catch{res.status(503).json({error:"Catalogue unavailable"})}});
 app.get("/api/admin/products",admin,async(_req,res)=>{try{const r=await pool.query("select * from products order by id desc");res.json(r.rows)}catch{res.status(503).json({error:"Database unavailable"})}});
 app.post("/api/admin/products",admin,async(req,res)=>{const parsed=catalogueSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:"Validation failed",details:parsed.error.flatten()});return;}const p=parsed.data;try{const r=await pool.query("insert into products(name,category,description,image_url,demo_video_url,published,fireworks,section_slug,price_paise) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *",[p.name,p.category,p.description,p.imageUrl||null,p.demoVideoUrl||null,p.published,p.fireworks,p.sectionSlug,p.pricePaise]);res.status(201).json(r.rows[0])}catch{res.status(503).json({error:"Database unavailable"})}});
 app.put("/api/admin/products/:id",admin,async(req,res)=>{const id=Number(req.params.id),parsed=catalogueSchema.safeParse(req.body);if(!Number.isSafeInteger(id)||id<1||!parsed.success){res.status(400).json({error:"Invalid product"});return;}const p=parsed.data;try{const r=await pool.query("update products set name=$1,category=$2,description=$3,image_url=$4,demo_video_url=$5,published=$6,fireworks=$7,section_slug=$8,price_paise=$9 where id=$10 returning *",[p.name,p.category,p.description,p.imageUrl||null,p.demoVideoUrl||null,p.published,p.fireworks,p.sectionSlug,p.pricePaise,id]);res.status(r.rowCount?200:404).json(r.rows[0]||{error:"Not found"})}catch{res.status(503).json({error:"Database unavailable"})}});
 app.delete("/api/admin/products/:id",admin,async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1){res.status(400).json({error:"Invalid id"});return;}try{const r=await pool.query("UPDATE products SET published=false WHERE id=$1 RETURNING id",[id]);res.status(r.rowCount?204:404).end()}catch{res.status(503).json({error:"Unable to unpublish product"})}});
 app.use((_req,res)=>res.status(404).json({error:"Not found"}));return app;
}
