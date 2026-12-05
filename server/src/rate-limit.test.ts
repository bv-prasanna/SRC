import test from "node:test";
import assert from "node:assert/strict";
import {postgresRateLimit} from "./rate-limit.js";

function response(){
 const state:any={headers:{},statusCode:200,body:null};
 return {state,setHeader:(k:string,v:string)=>state.headers[k]=v,status:(n:number)=>{state.statusCode=n;return this},json:(v:any)=>{state.body=v;return this}};
}
test("PostgreSQL rate limiter allows requests within shared quota",async()=>{
 let next=0;
 const db={query:async()=>({rows:[{hits:2,window_start:new Date()}]})};
 const res=response();
 await postgresRateLimit(db as any,{windowSeconds:900,limit:8,scope:"auth.login"})({ip:"192.0.2.1",socket:{remoteAddress:"192.0.2.1"}} as any,res as any,()=>{next++});
 assert.equal(next,1);assert.equal(res.state.headers["RateLimit-Remaining"],"6");
});
test("PostgreSQL rate limiter rejects over-quota requests",async()=>{
 let next=0;
 const db={query:async()=>({rows:[{hits:9,window_start:new Date()}]})};
 const res=response();
 await postgresRateLimit(db as any,{windowSeconds:900,limit:8,scope:"auth.login"})({ip:"192.0.2.1",socket:{remoteAddress:"192.0.2.1"}} as any,res as any,()=>{next++});
 assert.equal(next,0);assert.equal(res.state.statusCode,429);assert.ok(res.state.headers["Retry-After"]);
});
test("PostgreSQL rate limiter fails closed when shared store is unavailable",async()=>{
 const res=response();
 await postgresRateLimit({query:async()=>{throw Error("db down")}} as any,{windowSeconds:900,limit:8,scope:"auth.login"})({ip:"192.0.2.1",socket:{remoteAddress:"192.0.2.1"}} as any,res as any,()=>{});
 assert.equal(res.state.statusCode,503);
});
