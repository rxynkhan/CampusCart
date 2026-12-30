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
const form=(username='',name='Rayyan Khan',studentId='')=>{const v=new FormData();v.set('username',username);v.set('studentId',studentId);v.set('name',name);v.set('password','Original1!Fixture');return v;};
for(const username of ['Rayyan_1','Rayyan.1','Rayyan-1','Rayyan@1','Rayyan 1','Rayyan','123456','ab','a'.repeat(41)]){
  await assert.rejects(context.authenticate('register',form(username)),/at least one letter and one number/);
}
for(const name of ['Rayyan1','123','Rayyan!','Rayyan-Khan','Rayyan_Khan','Rayyan\tKhan','','a'.repeat(61)]){
  await assert.rejects(context.authenticate('register',form('Rayyan1',name)),/letters and spaces only/);
}
for(const username of ['Rayyan@1','Rayyan 1','ab']){
  await assert.rejects(context.authenticate('login',form(username)),/at least one letter and one number/);
}
for(const id of ['IU9-0326-1234','IU09-0326-123','IU09-0326-12345','xx09-0326-1234','IU09_0326_1234']){
  await assert.rejects(context.authenticate('register',form('','Rayyan Khan',id)),/IU00-0000-0000/);
  await assert.rejects(context.authenticate('login',form('','Rayyan Khan',id)),/IU00-0000-0000/);
}
for(const action of ['register','login']){
  await assert.rejects(context.authenticate(action,form()),/either a username or an Iqra student ID/);
  await assert.rejects(context.authenticate(action,form('Rayyan1','Rayyan Khan','IU09-0326-1234')),/not both/);
  await assert.rejects(context.authenticate(action,form('IU09-0326-1234')),/student ID field/);
}
assert.equal(requests.length,0);
await context.authenticate('register',form('Rayyan1'));
assert.equal(requests[0].handle,'rayyan1');
assert.equal(requests[0].name,'Rayyan Khan');
await context.authenticate('login',form('Rayyan1'));
await context.authenticate('login',form('existing-user'));
assert.equal(requests[2].handle,'existing-user');
await context.authenticate('register',form('','Rayyan Khan','IU09-0326-1234'));
assert.equal(requests[3].handle,'iu09-0326-1234');
assert.equal(requests[3].identifierType,'studentId');
await context.authenticate('login',form('','Rayyan Khan','iu09-0326-1234'));
assert.equal(requests[4].handle,'iu09-0326-1234');
vm.runInContext('model={user:null};',context);
assert.match(context.authPage(),/Letters and spaces only/);
assert.match(context.authPage(),/No spaces or special characters/);
assert.match(context.authPage(),/Iqra University student ID/);
assert.match(context.authPage(),/IU00-0000-0000/);
console.log('Browser account validation tests passed.');
