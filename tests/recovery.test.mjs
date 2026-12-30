// Node 24: node --disable-warning=ExperimentalWarning --experimental-transform-types tests/recovery.test.mjs
// Exercise the deployed Edge handlers and Web Crypto with an in-memory Auth/RPC adapter.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const handle='qastudent7', legacyHandle='qa-student', legacyLetters='legacyuser', studentId='iu09-0326-9999', member=crypto.randomUUID(), session=crypto.randomUUID();
const email='recovery-fixture@example.invalid', originalPassword='Original1!Fixture';
const oldPassword=()=>account.password;
const account={password:originalPassword,destination:null};
const secondary=new Map();
const user={id:member,email,email_confirmed_at:new Date().toISOString(),app_metadata:{}};
const jwt=['test',Buffer.from(JSON.stringify({session_id:session,amr:[{method:'otp',timestamp:Math.floor(Date.now()/1000)}]})).toString('base64url'),'fixture'].join('.');
let record=null,updates=0,revocations=0,blocked=false;
globalThis.ccMock=()=>({
  rpc:async(name,{command,p}={})=>{
    let data;
    if(name==='cc_registration_slot'||name==='cc_session_ok')data=true;
    else if(name==='cc_username_service'){
      if(command==='proof')data=p.member===member || [handle,legacyHandle].includes(p.handle)?record:null;
      if(command==='destination')data=[handle,legacyHandle,legacyLetters].includes(p.handle)?account.destination:secondary.get(p.handle)?.destination||null;
      if(command==='reserve'){
        if(p.handle===handle){data=!record;if(data){account.destination=p.destination;record={member,version:1,...p.proof};}}
        else {data=!secondary.has(p.handle);if(data)secondary.set(p.handle,{destination:p.destination,proof:p.proof});}
      }
    }else if(name==='cc_recovery_service'){
      if(command==='limit')data=!blocked;
      if(command==='claim'){
        data=p.version===record.version&&!record.lease;
        if(data){record.lease=p.lease;record.version++;if(p.next_hash)record.code_hash=p.next_hash;}
      }
      if(command==='finish'){
        data=p.lease===record.lease;
        if(data){record.lease=null;if(p.restore)record.code_hash=p.restore;if(p.success)revocations++;}
      }
      if(command==='configure'){for(const field of ['q1','q2','a1','a2','code_hash'])if(p[field])record[field]=p[field];record.version++;data=true;}
      if(command==='info')data={enrolled:!!record,q1:record?.q1,q2:record?.q2};
    }
    return {data,error:null};
  },
  auth:{
    getUser:async token=>({data:{user:token===jwt?user:null},error:null}),
    signInWithPassword:async p=>{const ok=([email,account.destination].includes(p.email)&&p.password===account.password)||([...secondary.values()].some(x=>x.destination===p.email)&&p.password===originalPassword);return {data:{user:ok?user:null,session:ok?{access_token:jwt,refresh_token:'test-token'}:null},error:null};},
    signOut:async()=>({error:null}),
    admin:{createUser:async p=>{assert.match(p.email,/^username[.].+@accounts[.]campuscart[.]invalid$/);assert.equal(p.password,originalPassword);return {data:{user},error:null};},updateUserById:async(id,p)=>{assert.equal(id,member);updates++;account.password=p.password;return {data:{user},error:null};}}
  }
});
const fake='data:text/javascript,'+encodeURIComponent('export const createClient=(...args)=>globalThis.ccMock(...args);');
registerHooks({resolve(s,ctx,next){return s.startsWith('npm:@supabase/supabase-js@')?{url:fake,shortCircuit:true}:next(s,ctx);}});
let handler;
const env={SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-service-material',CAMPUSCART_PUBLISHABLE_KEY:'test-publishable-key'};
globalThis.Deno={env:{get:name=>env[name]},serve:fn=>{handler=fn;}};
await import('../supabase/functions/campuscart-access/index.ts');const access=handler;
await import('../supabase/functions/campuscart-account/index.ts');const recovery=handler;
async function invoke(fn,body,auth=false){
  const req=new Request('https://example.invalid/functions',{method:'POST',headers:{apikey:env.CAMPUSCART_PUBLISHABLE_KEY,
    ...(auth?{authorization:'Bearer '+jwt}:{}),'content-type':'application/json'},body:JSON.stringify(body)});
  const res=await fn(req);return {status:res.status,p:await res.json()};
}
const answers={q1:'school',a1:'  River   Road  ',q2:'book',a2:'Saffron Tree'};
const enrollment={action:'register',handle,name:'Rayyan Khan',password:originalPassword,...answers};
for(const invalid of ['qa-student','qa_student','qa.student','qa@name','qa student','abc','123456','123','ab','a'.repeat(41),'Ｋhan',12345]){
  const res=await invoke(access,{...enrollment,handle:invalid});
  assert.equal(res.status,400);assert.match(res.p.error,/at least one letter and one number/);
}
for(const name of ['Rayyan123','123','Rayyan@Khan','Rayyan-Khan','Rayyan_Khan','Rayyan\tKhan','',42,'a'.repeat(61)]){
  const res=await invoke(access,{...enrollment,name});
  assert.equal(res.status,400);assert.match(res.p.error,/letters and spaces only/);
}
assert.equal(record,null);
assert.equal((await invoke(access,{...enrollment,password:'weak'})).status,400);
let reply=await invoke(access,enrollment);assert.equal(reply.status,200);
assert.equal((await invoke(access,{...enrollment,handle:handle.toUpperCase()})).status,409);
for(const id of ['IU9-0326-1234','IU09-326-1234','IU09-0326-123','IU09-0326-12345','IUAA-0326-1234','XX09-0326-1234','IU09_0326_1234','123456']){
  const res=await invoke(access,{...enrollment,handle:id,identifierType:'studentId'});
  assert.equal(res.status,400);assert.match(res.p.error,/IU00-0000-0000/);
}
assert.equal((await invoke(access,{...enrollment,handle:studentId,identifierType:'username'})).status,400);
const studentEnrollment={...enrollment,handle:studentId,identifierType:'studentId'};
// Both accounts may have the same display name; only the identifier is unique.
const studentAttempts=await Promise.all([invoke(access,studentEnrollment),invoke(access,{...studentEnrollment,handle:studentId.toUpperCase()})]);
assert.deepEqual(studentAttempts.map(x=>x.status).sort(),[200,409]);
assert.equal((await invoke(access,{action:'login',handle:studentId.toUpperCase(),identifierType:'studentId',password:originalPassword})).status,200);
assert.equal((await invoke(access,{action:'login',handle:studentId,identifierType:'studentId',password:'wrong'})).status,401);
assert.equal((await invoke(access,{action:'login',handle:handle.toUpperCase(),password:originalPassword})).status,200);
assert.equal((await invoke(access,{action:'login',handle:legacyHandle,password:originalPassword})).status,200);
assert.equal((await invoke(access,{action:'login',handle:legacyLetters,identifierType:'username',password:originalPassword})).status,200);
for(const invalid of ['other-name','qa@name','qa student','qa_name','qa.name','123456','nobody',12345]){
  const res=await invoke(access,{action:'login',handle:invalid,password:originalPassword});
  assert.equal(res.status,400);assert.match(res.p.error,/at least one letter and one number/);
}
assert.equal((await invoke(access,{action:'login',handle,password:'wrong'})).status,401);
const code=reply.p.code;
assert.match(code,/^[A-Z2-9]{5}(-[A-Z2-9]{5}){4}$/);
assert.ok(!JSON.stringify(record).includes(code));assert.ok(!JSON.stringify(record).includes('river'));
const reset={action:'reset',method:'code',username:handle,code,newPassword:'Updated9!Fixture'};
let missing=await invoke(recovery,{...reset,username:''});
assert.match(missing.p.error,/Please enter your username or Iqra student ID along with/);
assert.equal((await invoke(recovery,{...reset,username:'other'})).status,400);
assert.equal((await invoke(recovery,{...reset,username:'IU99-0000-000',identifierType:'studentId'})).status,400);
assert.equal((await invoke(recovery,{...reset,newPassword:'weak'})).status,400);
assert.equal((await invoke(recovery,{...reset,code:'wrong'})).status,400);
assert.equal((await invoke(recovery,{...reset,newPassword:'UPPERCASE77!'})).status,400);
assert.equal(updates,0);
const attempts=await Promise.all([invoke(recovery,reset),invoke(recovery,reset)]);
assert.equal(attempts.filter(x=>x.status===200).length,1);
assert.equal(updates,1);assert.equal(revocations,1);
const replacement=attempts.find(x=>x.status===200).p.code;
assert.notEqual(replacement,code);
assert.equal((await invoke(recovery,reset)).status,400);
const questions={action:'reset',method:'questions',username:handle,q2:'school',a2:'RIVER road',q1:'book',a1:'  saffron tree ',newPassword:'Another4!Fixture'};
assert.equal((await invoke(recovery,{...questions,a2:'wrong'})).status,400);
assert.equal((await invoke(recovery,questions)).status,200);assert.equal(oldPassword(),questions.newPassword);
assert.equal((await invoke(recovery,{action:'rotate',current:'wrong'},true)).status,403);
reply=await invoke(recovery,{action:'rotate',current:oldPassword()},true);assert.equal(reply.status,200);assert.notEqual(reply.p.code,replacement);
assert.equal((await invoke(recovery,{...reset,code:replacement})).status,400);
const changed={q1:'teacher',a1:'Pine Hill',q2:'street',a2:'Leaf Walk'};
assert.equal((await invoke(recovery,{action:'questions',current:oldPassword(),...changed},true)).status,200);
assert.equal((await invoke(recovery,questions)).status,400);
assert.equal((await invoke(recovery,{...questions,...changed})).status,200);
blocked=true;assert.equal((await invoke(recovery,{...reset,code:reply.p.code})).status,429);
console.log('Edge recovery tests passed: username registration and login, mandatory username, both proofs, password policy, code rotation, concurrency, reauthentication, question changes, session revocation and throttling.');
