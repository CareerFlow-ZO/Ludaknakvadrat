// Live, restricted quota. No database context is sent to the model.
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 const fail=(status,error)=>res.status(status).json({error});
 if(req.headers.origin!=='https://app.lnkbusiness.eu')return fail(403,'Origin not allowed');
 if(req.method!=='POST')return fail(405,'Method not allowed');
 if(process.env.VERCEL_ENV!=='production'||process.env.LNK_AI_LIVE_ENABLED!=='true')return fail(503,'AI ni aktiviran.');
 // Only the explicitly budgeted production key is allowed; do not fall back to unbudgeted credentials.
 const token=process.env.LNK_AI_LIVE_GATEWAY_KEY;
 if(!token)return fail(503,'AI povezava ni nastavljena.');
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(auth))return fail(401,'Prijava je obvezna.');
 const b=req.body;
 if(!b||typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>1800||typeof b.tenant!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.tenant))return fail(400,'Neveljavna zahteva.');
 try{
 const quota=await fetch('https://flmjhgpofacfdetfvopr.supabase.co/rest/v1/rpc/lnk_live_ws_ai_reserve',{method:'POST',headers:{apikey:'sb_publishable_4Ma4XQlWSHYQfrb8N2i3Lg_Alvq8vcU',Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({p_tenant:b.tenant}),signal:AbortSignal.timeout(8000)});
 if(!quota.ok)return fail(403,'Dostop ni dovoljen.');
 if(await quota.json()!==true)return fail(429,'Dnevna omejitev je dosežena.');
 const response=await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-4.1-mini',max_tokens:400,messages:[{role:'system',content:'Si LNK BUSINESS poslovni pomočnik. Odgovarjaj v jeziku uporabnika. Pripravi kratke uporabne osnutke. Ne trdi, da si izvedel dejanja ali da poznaš podatke podjetja. Ne izdajaj računov, ne obljubljaj pravne ali davčne skladnosti.'},{role:'user',content:b.prompt.trim()}]}),signal:AbortSignal.timeout(20000)});
 if(!response.ok){
  const payload=await response.json().catch(()=>null);
  const known=['customer_verification_required','insufficient_funds','quota_for_entity_exceeded','invalid_api_key','model_not_found','rate_limit_exceeded','forbidden','permission_denied'];
  const candidates=[payload?.error?.type,payload?.error?.code,payload?.type,payload?.code];
  const code=candidates.find(v=>known.includes(v))||'unknown';
  console.warn('AI Gateway upstream HTTP '+response.status+' ('+code+')');
  const message={
   customer_verification_required:'Vercel zahteva potrditev plačilnega sredstva za AI Gateway. Obrnite se na skrbnika.',
   insufficient_funds:'AI Gateway nima razpoložljivih kreditov. Uporabite lokalno predlogo.',
   quota_for_entity_exceeded:'Proračun AI Gateway je dosežen. Uporabite lokalno predlogo.',
   invalid_api_key:'AI povezava ni veljavna. Obrnite se na skrbnika.',
   model_not_found:'AI model trenutno ni dostopen.',
   rate_limit_exceeded:'AI ponudnik je začasno omejil zahtevke.'
  }[code]||('AI ponudnik ni na voljo (HTTP '+response.status+').');
  return res.status(502).json({error:message,code});
 }
 const data=await response.json(),answer=data.choices?.[0]?.message?.content;
 if(typeof answer!=='string'||!answer.trim())return fail(502,'AI ni vrnil odgovora.');
 return res.status(200).json({answer});
 }catch{return fail(502,'Povezava ni uspela.');}
};