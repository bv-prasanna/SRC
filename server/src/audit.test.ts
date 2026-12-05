import test from "node:test";
import assert from "node:assert/strict";
import {writeAuditEvent} from "./audit.js";

test("audit writer persists only allowlisted metadata and no actor by default",async()=>{
 let captured:any[]=[];
 const client={query:async(sql:string,values:any[])=>{captured=[sql,values];return {rowCount:1}}};
 await writeAuditEvent(client as any,{action:"payment.captured",targetType:"order",targetId:42,metadata:{providerPaymentId:"pay_123",amountPaise:2500,pan:"ABCDE1234F",email:"person@example.com"}});
 assert.match(captured[0],/INSERT INTO security_audit_events/);
 assert.equal(captured[1][0],null);
 assert.deepEqual(JSON.parse(captured[1][5]),{providerPaymentId:"pay_123",amountPaise:2500});
});
test("audit event names are validated",async()=>{
 const client={query:async()=>({rowCount:1})};
 await assert.rejects(()=>writeAuditEvent(client as any,{action:"bad action",targetType:"order"}),/INVALID_AUDIT_EVENT/);
});
