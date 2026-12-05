import {createHash} from "node:crypto";
import type {RequestHandler} from "express";
import type {Pool} from "pg";

export function postgresRateLimit(db:Pick<Pool,"query">,options:{windowSeconds:number;limit:number;scope:string}):RequestHandler{
 if(!Number.isInteger(options.windowSeconds)||options.windowSeconds<1||!Number.isInteger(options.limit)||options.limit<1||!/^[a-z][a-z0-9_.-]{1,48}$/.test(options.scope))throw new Error("INVALID_RATE_LIMIT_CONFIG");
 return async(req,res,next)=>{
  const clientAddress=req.ip||req.socket.remoteAddress||"unknown";
  const digest=createHash("sha256").update(options.scope+"\0"+clientAddress).digest("hex");
  try{
   const result=await db.query(
    "INSERT INTO src_rate_limit_buckets(bucket_key,window_start,hits,expires_at) VALUES($1,to_timestamp(floor(extract(epoch FROM now())/$2::double precision)*$2::double precision),1,to_timestamp((floor(extract(epoch FROM now())/$2::double precision)+1)*$2::double precision)) ON CONFLICT(bucket_key,window_start) DO UPDATE SET hits=src_rate_limit_buckets.hits+1 RETURNING hits,window_start",
    [digest,options.windowSeconds]
   );
   const hits=Number(result.rows[0]?.hits||0);
   const windowStart=new Date(result.rows[0]?.window_start||Date.now()).getTime();
   const retry=Math.max(1,Math.ceil((windowStart+options.windowSeconds*1000-Date.now())/1000));
   res.setHeader("RateLimit-Limit",String(options.limit));
   res.setHeader("RateLimit-Remaining",String(Math.max(0,options.limit-hits)));
   if(hits>options.limit){res.setHeader("Retry-After",String(retry));res.status(429).json({error:"Too many attempts. Try again later."});return}
   next();
  }catch{
   // Fail closed: auth endpoints are not allowed to bypass throttling when storage is unavailable.
   res.status(503).json({error:"Request protection temporarily unavailable"});
  }
 };
}
