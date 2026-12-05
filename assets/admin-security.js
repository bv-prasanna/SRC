(()=>{"use strict";
 window.SRCAdminSecurity=Object.freeze({
  async login(api,credentials){
   let result=await api("/api/auth/login",{method:"POST",body:JSON.stringify(credentials)});
   if(result.mfaRequired){
    const code=prompt("Administrator verification required. Enter your authenticator code or one-time recovery code:");
    if(!code)throw Error("Administrator MFA verification is required.");
    result=await api("/api/auth/mfa/verify",{method:"POST",body:JSON.stringify({challengeToken:result.challengeToken,code:code.trim()})});
   }
   return result;
  }
 });
})();