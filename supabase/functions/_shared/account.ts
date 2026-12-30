import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
const publicKey = Deno.env.get("CAMPUSCART_PUBLISHABLE_KEY") || "sb_publishable_PZd0EofehqHxCg0ypiSvSQ_7Hi-vQmI";
const pepper = Deno.env.get("CAMPUSCART_RECOVERY_PEPPER") || key;
const authOptions = {persistSession:false, autoRefreshToken:false, detectSessionInUrl:false};
export const admin = createClient(url, key, {auth:authOptions, global:{fetch:(request,init) => {
  const h = new Headers(init?.headers);
  if (key.startsWith("sb_secret_") && h.get("Authorization")==="Bearer "+key) h.delete("Authorization");
  return fetch(request,{...init,headers:h});
}}});
const encoder = new TextEncoder();
const pepperKey = crypto.subtle.importKey("raw",encoder.encode(pepper),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
const hex = (b:ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2,"0")).join("");
const signed = async (value:string) => hex(await crypto.subtle.sign("HMAC",await pepperKey,encoder.encode("CampusCart recovery v1|"+value)));
// Existing identifiers remain usable for login and recovery; new usernames must mix ASCII letters and digits.
export const validHandle = (s:string) => /^[A-Za-z0-9][A-Za-z0-9_.-]{2,39}$/.test(s);
export const validNewHandle = (s:string) => /^[A-Za-z0-9]{3,40}$/.test(s) && /[A-Za-z]/.test(s) && /[0-9]/.test(s);
export const validStudentId = (s:string) => /^[Ii][Uu][0-9]{2}-[0-9]{4}-[0-9]{4}$/.test(s);
export const usernameGuide = "Username must contain at least one letter and one number (3 to 40 characters). No spaces or special characters.";
export const studentIdGuide = "Enter an Iqra University student ID in the format IU00-0000-0000.";

export function accountIdentifier(value:unknown,kind:unknown,registering=false) {
  const input=typeof value==="string"?value.trim():"";
  // Infer the identifier only for older cached clients that sent a single field.
  const type=kind===undefined?(validStudentId(input)?"studentId":"username"):kind;
  if(type==="studentId"){
    if(!validStudentId(input))throw new Fault(400,studentIdGuide);
  }else if(type==="username"){
    if(validStudentId(input))throw new Fault(400,"Enter your student ID in the Iqra student ID field.");
    if(!(registering?validNewHandle(input):validHandle(input)))throw new Fault(400,usernameGuide);
  }else throw new Fault(400,"Choose a username or Iqra student ID.");
  return {handle:input.toLowerCase(),identifierType:type};
}
export const validDisplayName = (s:string) => s.length<=60 && /^\p{L}+(?: +\p{L}+)*$/u.test(s);
export async function alias(handle:string) {
  return hex(await crypto.subtle.digest("SHA-256",encoder.encode("campuscart:"+handle)))+"@accounts.campuscart.invalid";
}
export function passwordRule(v:unknown) {
  if (typeof v!=="string" || Array.from(v).length<8 || !/[A-Z]/.test(v) || !/[a-z]/.test(v) || !/[0-9]/.test(v) || !/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(v))
    throw new Fault(400,"Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.");
  if (encoder.encode(v).length>72) throw new Fault(400,"Choose a password that fits within 72 bytes.");
}
export const questionIds = ["school","birthplace","book","teacher","street","keepsake"];
export function questions(input:Record<string,unknown>) {
  const pairs = [[input.q1,input.a1],[input.q2,input.a2]].map(([q,a]) => ({
    q:String(q||""), a:typeof a==="string"?a.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu," "):""
  })).sort((x,y)=>x.q.localeCompare(y.q));
  if (pairs[0].q===pairs[1].q || pairs.some(x=>!questionIds.includes(x.q) || x.a.length<3 || x.a.length>120))
    throw new Fault(400,"Choose two different questions and enter an answer of 3 to 120 characters for each.");
  return pairs;
}
export function newCode() {
  const alphabet="23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from(crypto.getRandomValues(new Uint8Array(25)),n=>alphabet[n&31]).join("").match(/.{5}/g)!.join("-");
}
export const codeHash = (salt:string,code:string) => signed("code|"+salt+"|"+code.toUpperCase().replace(/[\s-]/g,""));
async function answerHash(salt:string,q:string,a:string) {
  const material=await crypto.subtle.importKey("raw",encoder.encode(await signed("answer|"+q+"|"+a)),"PBKDF2",false,["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations:210000,salt:encoder.encode(salt+"|"+q)},material,256));
}
export async function answerHashes(salt:string,pairs:ReturnType<typeof questions>) {
  const [a1,a2]=await Promise.all(pairs.map(x=>answerHash(salt,x.q,x.a)));
  return {q1:pairs[0].q,a1,q2:pairs[1].q,a2};
}
export function equal(a:string,b:string) {
  if(a.length!==b.length)return false;
  let diff=0; for(let i=0;i<a.length;i++) diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
export class Fault extends Error {constructor(public status:number,message:string){super(message);}}
export async function db(command:string,p:Record<string,unknown>) {
  const {data,error}=await admin.rpc("cc_recovery_service",{command,p});
  if(error)throw new Fault(503,"Account recovery is temporarily unavailable. Try again.");
  return data;
}
export async function limit(req:Request,handle:string,mode:string) {
  const source=req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for")||"unknown").split(",").at(-1)!.trim();
  const addr=await signed("network|"+mode+"|"+source);
  if(mode==="register"){
    const r=await admin.rpc("cc_registration_slot",{p_key:addr});
    if(r.error)throw new Fault(503,"Registration is temporarily unavailable.");
    if(!r.data)throw new Fault(429,"Too many registrations. Try again later.");
    return;
  }
  if(!await db("limit",{key:addr,maximum:45}) ||
    !await db("limit",{key:await signed("account|"+mode+"|"+handle),maximum:mode==="reset"?5:12}))
    throw new Fault(429,"Too many attempts. Try again in 15 minutes.");
}
export function passwordClient() {
  return createClient(url,publicKey,{auth:authOptions});
}
export async function usernameService(command:string,p:Record<string,unknown>) {
  const {data,error}=await admin.rpc("cc_username_service",{command,p});
  if(error)throw new Fault(503,"Account access is temporarily unavailable. Try again.");
  return data;
}
export const recoveryFor=(p:Record<string,unknown>)=>usernameService("proof",p);
export async function identity(req:Request) {
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer /i,"");
  if(!token)throw new Fault(401,"Log in again to continue.");
  const client=createClient(url,publicKey,{auth:authOptions,global:{headers:{Authorization:"Bearer "+token}}});
  const [result,session]=await Promise.all([admin.auth.getUser(token),client.rpc("cc_session_ok")]);
  if(result.error || !result.data.user || !session.data)throw new Fault(401,"Your session has expired. Log in again.");
  return result.data.user;
}
export async function recheck(email:string,id:string,password:unknown) {
  if(typeof password!=="string" || !password)throw new Fault(400,"Enter your current password.");
  const client=createClient(url,publicKey,{auth:authOptions});
  const {data,error}=await client.auth.signInWithPassword({email,password});
  if(error || data.user?.id!==id)throw new Fault(403,"Your current password is incorrect.");
  await client.auth.signOut({scope:"local"});
}
type Input = Record<string,unknown>;
export function serve(handler:(req:Request,p:Input)=>Promise<object>,maxBytes=8192) {
  const origins=new Set([Deno.env.get("CAMPUSCART_SITE_ORIGIN")||"https://rxynkhan.github.io","http://127.0.0.1:4173","http://localhost:4173"]);
  Deno.serve(async req=>{
    const origin=req.headers.get("Origin")||"";
    const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",
      "Access-Control-Allow-Origin":origins.has(origin)?origin:"https://rxynkhan.github.io",
      "Access-Control-Allow-Headers":"apikey,authorization,content-type,x-client-info",
      "Access-Control-Allow-Methods":"POST, OPTIONS"};
    const out=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers});
    try{
      if(origin && !origins.has(origin))throw new Fault(403,"Unsupported site.");
      if(req.method==="OPTIONS")return new Response(null,{headers,status:204});
      if(req.method!=="POST")throw new Fault(405,"Use POST.");
      if(req.headers.get("apikey")!==publicKey)throw new Fault(401,"Application key required.");
      if(Number(req.headers.get("content-length")||0)>maxBytes)throw new Fault(413,"Request too large.");
      const reader=req.body?.getReader(); if(!reader)throw new Fault(400,"Invalid request.");
      const decoder=new TextDecoder();let raw="",size=0;
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
        if(size>maxBytes){await reader.cancel();throw new Fault(413,"Request too large.");}raw+=decoder.decode(value,{stream:true});}
      let p;try{p=JSON.parse(raw+decoder.decode());}catch{throw new Fault(400,"Invalid request.");}
      if(!p||typeof p!=="object"||Array.isArray(p))throw new Fault(400,"Invalid request.");
      return out(200,await handler(req,p));
    }catch(e){return e instanceof Fault?out(e.status,{error:e.message}):out(503,{error:"This action is temporarily unavailable. Please try again."});}
  });
}
