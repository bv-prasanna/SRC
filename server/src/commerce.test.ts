import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {checkoutSchema,validHmac,validPaymentSignature} from "./commerce.js";
const basic={sectionSlug:"stationery",address:"123 Example Road Bengaluru Karnataka 560040",warehouseCode:"MAIN",idempotencyKey:"d0cba8e1-d857-4a4a-9367-accc8464fd93",items:[{productId:5,quantity:2}]};
test("standard-goods checkout schema validates",()=>assert.equal(checkoutSchema.safeParse(basic).success,true));
test("fireworks cannot enter checkout",()=>assert.equal(checkoutSchema.safeParse({...basic,sectionSlug:"crackers"}).success,false));
test("invalid negative quantities rejected",()=>assert.equal(checkoutSchema.safeParse({...basic,items:[{productId:5,quantity:-1}]}).success,false));
test("requires long shipping address",()=>assert.equal(checkoutSchema.safeParse({...basic,address:"short"}).success,false));
test("idempotency key must be UUID",()=>assert.equal(checkoutSchema.safeParse({...basic,idempotencyKey:"bad"}).success,false));
test("payment HMAC matches provider signature",()=>{
 const sig=createHmac("sha256","server-only-secret").update("order_123|pay_123").digest("hex");
 assert.equal(validPaymentSignature("order_123","pay_123",sig,"server-only-secret"),true);
 assert.equal(validPaymentSignature("order_123","pay_wrong",sig,"server-only-secret"),false);
 assert.equal(validPaymentSignature("order_123","pay_123","not-signature","server-only-secret"),false);
});
test("webhook HMAC uses original bytes and rejects tampering",()=>{
 const raw='{"event":"payment.captured","payload":{"x":"é"}}';
 const sig=createHmac("sha256","webhook-secret").update(raw).digest("hex");
 assert.equal(validHmac(raw,sig,"webhook-secret"),true);
 assert.equal(validHmac(raw+" ",sig,"webhook-secret"),false);
 assert.equal(validHmac(raw,sig,""),false);
});

test("captureConfirmedPayment joins caller transaction and does not commit independently",async()=>{
 const statements:string[]=[];
 const client={query:async(sql:string)=>{
  statements.push(sql);
  if(sql.includes("SELECT id,status,amount_paise"))return {rowCount:1,rows:[{id:7,status:"PENDING_PAYMENT",amount_paise:2500,currency:"INR",razorpay_payment_id:null,quote_snapshot:{},coupon_code:null}]};
  if(sql.includes("SELECT stock_level_id,qty"))return {rowCount:1,rows:[{stock_level_id:3,qty:1,product_id:9,name_snapshot:"Notebook",unit_price_paise:2500}]};
  if(sql.includes("UPDATE stock_levels"))return {rowCount:1,rows:[{id:3}]};
  if(sql.includes("SELECT seller_name"))return {rowCount:1,rows:[{invoice_prefix:"SRC"}]};
  return {rowCount:1,rows:[]};
 }};
 const db={connect:async()=>{throw Error("must reuse transaction client")}};
 const {captureConfirmedPayment}=await import("./commerce.js");
 const result=await captureConfirmedPayment(db as any,"order_1","pay_1",2500,"INR",client as any);
 assert.equal(result.status,"PAID");
 assert.equal(statements.some(s=>s==="BEGIN"||s==="COMMIT"||s==="ROLLBACK"),false);
 assert.equal(statements.some(s=>s.includes("INSERT INTO security_audit_events")),true);
});
