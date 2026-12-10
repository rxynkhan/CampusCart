// Provisions username-based CampusCart identities. Supabase Auth stores and checks passwords.
// This endpoint has no operation for reading users, editing roles or accepting a user-supplied email.
const project = Deno.env.get("SUPABASE_URL")!;
const serverKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default
  || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const allowedKey = "sb_publishable_PZd0EofehqHxCg0ypiSvSQ_7Hi-vQmI";
const origins = new Set(["https://rxynkhan.github.io", "http://127.0.0.1:4173", "http://localhost:4173"]);
async function hash(s: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(bytes, n => n.toString(16).padStart(2,"0")).join("");
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const headers = { "Access-Control-Allow-Origin": origin && origins.has(origin) ? origin : "https://rxynkhan.github.io",
    "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" };
  const reply = (status:number, value:unknown) => new Response(JSON.stringify(value),{status,headers});
  if (origin && !origins.has(origin)) return reply(403,{error:"This origin is not supported."});
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (req.method !== "POST") return reply(405,{error:"Use POST."});
  if (req.headers.get("apikey") !== allowedKey) return reply(401,{error:"Application key required."});
  if (!serverKey) return reply(503,{error:"Account registration is temporarily unavailable."});
  try {
    if (Number(req.headers.get("content-length") || 0)>4096) return reply(413,{error:"Request too large."});
    const body=await req.text();
    if(body.length>4096)return reply(413,{error:"Request too large."});
    let input;
    try{input=JSON.parse(body);}catch{return reply(400,{error:"Invalid account details."});}
    if(!input||typeof input!=="object")return reply(400,{error:"Invalid account details."});
    const handle=String(input.handle || "").trim().toLowerCase();
    const name=String(input.name || "").trim();
    const password=typeof input.password==="string"?input.password:"";
    const quick=input.quick===true;
    if (!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(handle) || !name || name.length>60 ||
        (quick && !/^guest-[0-9a-f]{32}$/.test(handle))) {
      return reply(400,{error:"Choose a 3–40 character username and a display name of up to 60 characters."});
    }
    // Cached versions of Quick access generate a UUID followed by eight hex digits.
    const oldGuestKey=quick && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{20}$/.test(password);
    if (!oldGuestKey && (Array.from(password).length<8 || !/\p{Lu}/u.test(password) ||
        !/\p{Ll}/u.test(password) || !/\p{Nd}/u.test(password))) {
      return reply(400,{error:"Use at least 8 characters, including an uppercase letter, a lowercase letter, and a number."});
    }
    if (new TextEncoder().encode(password).length>72) {
      return reply(400,{error:"This password exceeds the 72-byte limit. Choose a shorter password."});
    }
    const adminHeaders:Record<string,string>={"apikey":serverKey,"Content-Type":"application/json"};
    if(!serverKey.startsWith("sb_secret_"))adminHeaders.Authorization="Bearer "+serverKey;
    const source=req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
      (req.headers.get("x-forwarded-for")||"unknown").split(",").at(-1)!.trim();
    const rate=await fetch(project+"/rest/v1/rpc/cc_registration_slot",{method:"POST",headers:adminHeaders,
      body:JSON.stringify({p_key:await hash(serverKey+"|signup|"+source)})});
    if(!rate.ok)return reply(503,{error:"Registration is temporarily unavailable."});
    if(await rate.json()!==true)return reply(429,{error:"Too many registrations from this network. Try again later."});
    const email=(await hash("campuscart:"+handle))+"@accounts.campuscart.invalid";
    const created=await fetch(project+"/auth/v1/admin/users",{method:"POST",headers:adminHeaders,body:JSON.stringify({
      email,password,email_confirm:true,user_metadata:{display_name:name},app_metadata:{access_type:quick?"quick":"member"}
    })});
    if(!created.ok){
      const result=await created.json().catch(()=>({}));
      const code=result.code || result.error_code;
      if(code==="weak_password")return reply(400,{error:"Choose a different password with at least 8 characters, including an uppercase letter, a lowercase letter, and a number."});
      if(code==="email_exists" || code==="user_already_exists" || (created.status===422 && /already.*(?:registered|exist)/i.test(result.msg || result.message || "")))
        return reply(409,{error:"That username is unavailable. Log in or choose another."});
      return reply(503,{error:"The account could not be created. Please try again."});
    }
    return reply(201,{created:true});
  }catch{return reply(503,{error:"Registration is temporarily unavailable. Please try again."});}
});
