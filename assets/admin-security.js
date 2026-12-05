(()=>{"use strict";
 window.SRCAdminSecurity=Object.freeze({
  async request(base,token,path,options={},allowStepUp=true){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   let response;
   try{response=await fetch(base+path,{...options,signal:controller.signal,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(options.headers||{})}})}finally{clearTimeout(timer)}
   if(response.status===204)return {};
   const data=await response.json().catch(()=>({}));
   if(!response.ok&&data.code==="MFA_STEP_UP_REQUIRED"&&allowStepUp){
    const code=prompt("This administrator action needs fresh MFA. Enter your current authenticator code:");
    if(!code)throw Error("Recent authenticator verification is required.");
    const step=await fetch(base+"/api/auth/mfa/step-up",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({code:code.trim()})});
    const stepResult=await step.json().catch(()=>({}));
    if(!step.ok)throw Error(stepResult.error||"Authenticator verification failed.");
    return window.SRCAdminSecurity.request(base,token,path,options,false);
   }
   if(!response.ok){const error=new Error(data.error||"Request failed: "+response.status);error.code=data.code;throw error}
   return data;
  },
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