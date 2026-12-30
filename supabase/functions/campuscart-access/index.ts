import {admin,alias,answerHashes,codeHash,Fault,limit,newCode,passwordClient,passwordRule,questions,serve,usernameService,validHandle,validNewHandle,validDisplayName} from "../_shared/account.ts";

serve(async(req,p)=>{
  const username=typeof p.handle==="string"?p.handle.trim():"",password=p.password;
  const registering=p.action==="register";
  if(!registering && p.action!=="login")throw new Fault(400,"Choose registration or login.");
  const usernameGuide="Use 3 to 40 letters and numbers only. No spaces or special characters.";
  if(!(registering?validNewHandle(username):validHandle(username)))throw new Fault(400,usernameGuide);
  const handle=username.toLowerCase();
  if(typeof password!=="string" || !password)throw new Fault(400,"Enter your password.");
  const name=typeof p.name==="string"?p.name.trim():"";
  if(registering){
    if(!validDisplayName(name))throw new Fault(400,"Enter a display name using letters and spaces only (up to 60 characters).");
    passwordRule(password);
  }
  await limit(req,handle,registering?"register":"login");
  const lookup={handle,legacy_alias:await alias(handle)};
  let email:string,code:string|undefined,known=true;
  if(registering){
    const pairs=questions(p),salt=crypto.randomUUID(),ticket=crypto.randomUUID();
    code=newCode();
    const proof={salt,code_hash:await codeHash(salt,code),...await answerHashes(salt,pairs)};
    email="username."+crypto.randomUUID()+"@accounts.campuscart.invalid";
    if(!await usernameService("reserve",{...lookup,ticket,destination:email,proof}))
      throw new Fault(409,"That username is already in use. Log in or choose another username.");
    // The destination is an internal Auth identifier generated here. No student email is accepted or contacted.
    const {error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:name,campuscart_ticket:ticket}});
    if(error){
      await usernameService("cancel",{handle,ticket});
      throw new Fault(503,"Account creation could not be confirmed. Try logging in before registering again.");
    }
  }else{
    const destination=await usernameService("destination",lookup);
    known=Boolean(destination);email=destination||lookup.legacy_alias;
  }
  const {data,error}=await passwordClient().auth.signInWithPassword({email,password});
  if(!known||error||!data.session){
    // Do not disclose whether an older punctuation-based username belongs to an account.
    if(!registering && !validNewHandle(username))throw new Fault(400,usernameGuide+" Existing accounts can still sign in with their original credentials.");
    throw new Fault(registering?503:401,registering?"Your account was created. Log in with your username and password.":"The username or password does not match.");
  }
  return {access_token:data.session.access_token,refresh_token:data.session.refresh_token,...(code?{code}:{})};
});
