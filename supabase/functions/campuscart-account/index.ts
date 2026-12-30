import { cleanListingPhotos } from "../_shared/media.ts";
import {admin,alias,answerHashes,codeHash,db,equal,Fault,identity,limit,newCode,passwordRule,questions,recheck,recoveryFor,serve,accountIdentifier} from "../_shared/account.ts";

const missing="Please enter your username or Iqra student ID along with your recovery code or security question answers.";
const mismatch=()=>new Fault(400,"The account identifier and recovery details did not match.");
serve(async(req,p)=>{
  if(p.action==="reset"){
    if(typeof p.username!=="string" || !p.username.trim())throw new Fault(400,missing);
    const {handle}=accountIdentifier(p.username,p.identifierType);
    if(p.method!=="code"&&p.method!=="questions")throw new Fault(400,"Choose a recovery method.");
    const pairs=p.method==="questions"?questions(p):null;
    if(!pairs && (typeof p.code!=="string" || !p.code.trim()))throw new Fault(400,"Enter your recovery code.");
    passwordRule(p.newPassword);
    await limit(req,handle,"reset");
    const row=await recoveryFor({handle,legacy_alias:await alias(handle)});
    const salt=row?.salt||"60d71661-d387-49a8-b1ee-5d141bc4961f",dummy="0".repeat(64);
    let ok;
    if(pairs){
      const h=await answerHashes(salt,pairs);
      const first=equal(h.a1,row?.a1||dummy),second=equal(h.a2,row?.a2||dummy);
      ok=first && second && h.q1===row?.q1 && h.q2===row?.q2;
    }else ok=equal(await codeHash(salt,String(p.code)),row?.code_hash||dummy);
    if(!row||!ok)throw mismatch();
    const lease=crypto.randomUUID(),code=pairs?null:newCode();
    if(!await db("claim",{member:row.member,version:row.version,lease,next_hash:code?await codeHash(salt,code):null}))
      throw new Fault(409,"Recovery details changed. Try again.");
    const {error}=await admin.auth.admin.updateUserById(row.member,{password:String(p.newPassword)});
    if(error){
      if(error.status && error.status>=400 && error.status<500)await db("finish",{member:row.member,lease,restore:row.code_hash});
      throw new Fault(400,"Password update could not be confirmed. Try signing in or use your other recovery method.");
    }
    await db("finish",{member:row.member,lease,success:true});
    return {reset:true,...(code?{code}:{})};
  }
  const user=await identity(req);
  if(p.action==="info")return await db("info",{member:user.id});
  if(!["setup","rotate","questions","deactivate","reactivate","delete"].includes(String(p.action)))throw new Fault(400,"Unknown action.");
  const quick=user.app_metadata.access_type==="quick";
  if(quick && !["deactivate","delete"].includes(String(p.action)))throw new Fault(400,"Use your regular CampusCart account.");
  await limit(req,user.id,"manage");
  if(!quick)await recheck(user.email!,user.id,p.current);
  if(["deactivate","reactivate","delete"].includes(String(p.action))){
    const choice=p.action==="delete"?"closing":p.action==="deactivate"?"inactive":"active";
    const step=await admin.rpc("cc_account_status",{person:user.id,choice});
    if(step.error)throw new Fault(409,step.error.message.includes("pickups")?"Complete or cancel your open pickups first.":"This account change is unavailable.");
    if(choice==="closing"){
      while (await cleanListingPhotos(user.id, true) === 100) { /* Remove the next batch before deleting the identity. */ }
      const files=await admin.storage.from("campuscart-avatars").remove([user.id+"/avatar.jpg"]);
      if(files.error)throw new Fault(503,"Your profile is hidden. Retry deletion to remove its picture.");
      const deletion=await admin.auth.admin.deleteUser(user.id);
      if(deletion.error)throw new Fault(503,"Your profile is hidden. Retry account deletion to finish.");
    }
    return {saved:true};
  }
  const row=await recoveryFor({member:user.id});
  if(!row && p.action!=="setup")throw new Fault(400,"Set up both recovery methods first.");
  if(row && p.action==="setup")throw new Fault(409,"Recovery is already set up.");
  const salt=row?.salt||crypto.randomUUID(), code=p.action==="questions"?null:newCode();
  const hashes=p.action==="rotate"?{}:await answerHashes(salt,questions(p));
  await db("configure",{member:user.id,version:row?.version,salt,...hashes,...(code?{code_hash:await codeHash(salt,code)}:{})});
  return {saved:true,...(code?{code}:{})};
});
