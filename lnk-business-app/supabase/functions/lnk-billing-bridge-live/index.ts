// Deployment: supply LNK_LIVE_BRIDGE_HASH securely or inject its SHA-256 digest during deployment; never embed the raw bridge key.
// Dedicated live-only billing bridge. Key verifier is SHA-256 of a random 256-bit server secret.
const EXPECTED_HASH = Deno.env.get('LNK_LIVE_BRIDGE_HASH')||'';
const PROJECT = 'https://flmjhgpofacfdetfvopr.supabase.co';
const operations = new Set(['lnk_live_checkout_reserve_live','lnk_live_checkout_bind_customer_live','lnk_live_checkout_bind_session_live','lnk_live_apply_subscription_event_live']);
const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
 const key=req.headers.get('x-lnk-bridge-key')||'';
 if(!/^[a-f0-9]{64}$/.test(EXPECTED_HASH)||!/^[a-f0-9]{64}$/.test(key))return reply(401,{error:'unauthorized'});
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