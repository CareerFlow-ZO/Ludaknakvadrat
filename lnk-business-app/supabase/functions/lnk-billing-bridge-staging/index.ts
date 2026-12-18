// Dedicated staging-only billing bridge. Key verifier is SHA-256 of a random 256-bit server secret.
const EXPECTED_HASH = 'efa953a26924c28a7d5fd915832eec1eddbf092496bf845e76362b7a6a041055';
const PROJECT = 'https://hcunktpmkwrdmtksbqfo.supabase.co';
const operations = new Set(['lnk_checkout_reserve_staging','lnk_checkout_bind_customer_staging','lnk_checkout_bind_session_staging','lnk_apply_subscription_event_staging']);
const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
 const key=req.headers.get('x-lnk-bridge-key')||'';
 if(!/^[a-f0-9]{64}$/.test(key))return reply(401,{error:'unauthorized'});
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
 const expected=new Uint8Array(EXPECTED_HASH.match(/../g)!.map(x=>parseInt(x,16)));
 let diff=0;for(let i=0;i<32;i++)diff|=digest[i]^expected[i];
 if(diff!==0)return reply(401,{error:'unauthorized'});
 const url=Deno.env.get('SUPABASE_URL');
 let service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
 let headers:Record<string,string>={'Content-Type':'application/json'};
 try {const modern=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default;if(typeof modern==='string'&&modern.startsWith('sb_secret_')){service=modern;headers.apikey=service;}else{headers.apikey=service;headers.Authorization='Bearer '+service;}}catch{return reply(503,{error:'configuration'});}
 if(url!==PROJECT||!service)return reply(503,{error:'configuration'});
 try{
  const raw=await req.text();if(raw.length>16000)return reply(413,{error:'payload_too_large'});
  const data=JSON.parse(raw);
  if(!operations.has(data.rpc)||!data.params||typeof data.params!=='object'||Array.isArray(data.params))return reply(400,{error:'unknown_operation'});
  const result=await fetch(PROJECT+'/rest/v1/rpc/'+data.rpc,{method:'POST',headers,body:JSON.stringify(data.params),signal:AbortSignal.timeout(7000)});
  if(!result.ok)return reply(result.status===401||result.status===403?403:result.status===400?400:502,{error:'database_rejected'});
  return reply(200,await result.json());
 }catch{return reply(502,{error:'unavailable'});}
});