// Exercise the actual browser auth handler without creating real users.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const requests=[];
const location={href:'https://example.invalid/register.html',origin:'https://example.invalid',search:'',hash:''};
const context=vm.createContext({
  document:{body:{dataset:{page:'register'}},querySelector:()=>null,addEventListener(){}},
  window:{addEventListener(){}},location,URL,URLSearchParams,TextEncoder,FormData,
  Market:{edge:async(name,body)=>{requests.push(body);return {access_token:'fixture',refresh_token:'fixture'};},readQuestions:()=>({}),strength:()=>'',questionFields:()=>''},
  cloud:{auth:{setSession:async()=>({error:null})}},Feedback:{go(){}}
});
vm.runInContext(readFileSync(new URL('../app.js',import.meta.url),'utf8'),context);
const form=(username,name='Rayyan Khan')=>{const v=new FormData();v.set('student',username);v.set('name',name);v.set('password','Original1!Fixture');return v;};
for(const username of ['Rayyan_1','Rayyan.1','Rayyan-1','Rayyan@1','Rayyan 1','ab','a'.repeat(41)]){
  await assert.rejects(context.authenticate('register',form(username)),/letters and numbers only/);
}
for(const name of ['Rayyan1','123','Rayyan!','Rayyan-Khan','Rayyan_Khan','Rayyan\tKhan','','a'.repeat(61)]){
  await assert.rejects(context.authenticate('register',form('Rayyan1',name)),/letters and spaces only/);
}
for(const username of ['Rayyan@1','Rayyan 1','ab']){
  await assert.rejects(context.authenticate('login',form(username)),/letters and numbers only/);
}
assert.equal(requests.length,0);
await context.authenticate('register',form('Rayyan1'));
assert.equal(requests[0].handle,'rayyan1');
assert.equal(requests[0].name,'Rayyan Khan');
await context.authenticate('login',form('Rayyan1'));
await context.authenticate('login',form('existing-user'));
assert.equal(requests[2].handle,'existing-user');
vm.runInContext('model={user:null};',context);
assert.match(context.authPage(),/Letters and spaces only/);
assert.match(context.authPage(),/No special characters/);
console.log('Browser account validation tests passed.');
