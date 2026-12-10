import {admin,alias,answerHashes,codeHash,Fault,limit,newCode,passwordRule,questions,recheck,serve,validHandle,verifiedEmail} from "../_shared/account.ts";

// Auth has already sent and verified an email OTP. This function cannot confirm an email or assign a role.
serve(async(req,p)=>{
  const {user,session}=await verifiedEmail(req);
  const handle=String(p.handle||"").trim().toLowerCase(),name=String(p.name||"").trim();
  if(!validHandle(handle))throw new Fault(400,"Use a username of 3 to 40 characters.");
  if(!["enroll","login"].includes(String(p.action)))throw new Fault(400,"Choose registration or login.");
  const enrolling=p.action==="enroll";
  if(enrolling && (!name||name.length>60))throw new Fault(400,"Enter a display name of up to 60 characters.");
  if(enrolling)passwordRule(p.password);
  await limit(req,user.id,enrolling?"register":"login");
  // Enrollment and login both prove the account password without replacing the verified email session.
  await recheck(user.email!,user.id,p.password);
  const payload:Record<string,unknown>={member:user.id,session,handle,alias:await alias(handle),name};
  let code;
  if(enrolling){
    const pairs=questions(p),salt=crypto.randomUUID();code=newCode();
    payload.proof={salt,code_hash:await codeHash(salt,code),...await answerHashes(salt,pairs)};
  }
  const {error}=await admin.rpc("cc_verified_service",{command:enrolling?"enroll":"login",p:payload});
  if(error)throw new Fault(400,enrolling?"That username or email is already registered. Log in or choose another username.":"The account details did not match.");
  return {saved:true,...(code?{code}:{})};
});
