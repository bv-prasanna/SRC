import type {PoolClient} from "pg";

const SAFE_METADATA_KEYS=new Set(["providerPaymentId","amountPaise","currency","eventId","eventType","result","reasonCode","role","scopeCount"]);
export type AuditInput={
 actorUserId?:number|string|null;
 action:string;
 targetType:string;
 targetId?:number|string|null;
 requestId?:string|null;
 metadata?:Record<string,string|number|boolean|null>;
};
export async function writeAuditEvent(client:Pick<PoolClient,"query">,event:AuditInput):Promise<void>{
 if(!/^[a-z][a-z0-9_.-]{2,99}$/.test(event.action)||!/^[a-z][a-z0-9_.-]{1,63}$/.test(event.targetType))throw new Error("INVALID_AUDIT_EVENT");
 const metadata:Record<string,string|number|boolean|null>={};
 for(const [key,value] of Object.entries(event.metadata||{})){
  if(SAFE_METADATA_KEYS.has(key)&&((value===null)||["string","number","boolean"].includes(typeof value)))metadata[key]=value;
 }
 await client.query(
  "INSERT INTO security_audit_events(actor_user_id,action,target_type,target_id,request_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)",
  [event.actorUserId??null,event.action,event.targetType,event.targetId==null?null:String(event.targetId),event.requestId??null,JSON.stringify(metadata)]
 );
}
