import test from "node:test";
import assert from "node:assert/strict";
import {decryptMfaSecret,encryptMfaSecret,totpStep} from "./mfa.js";
process.env.SRC_MFA_ENCRYPTION_KEY="ab".repeat(32);
test("MFA TOTP matches RFC 6238 SHA-1 six-digit vector",()=>{
 const secret="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
 assert.equal(totpStep(secret,"287082",59000),1);
 assert.equal(totpStep(secret,"000000",59000),null);
});
test("MFA secret is authenticated-encrypted and round trips",()=>{
 const cipher=encryptMfaSecret("JBSWY3DPEHPK3PXP",42);
 assert.equal(decryptMfaSecret(cipher,42),"JBSWY3DPEHPK3PXP");
 assert.throws(()=>decryptMfaSecret(cipher,43));
 const parts=cipher.split(":");parts[2]=parts[2].replace(/^./,parts[2][0]==="0"?"1":"0");
 assert.throws(()=>decryptMfaSecret(parts.join(":"),42));
});
test("MFA rejects malformed authenticator codes",()=>{
 assert.equal(totpStep("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ","12345",59000),null);
});
