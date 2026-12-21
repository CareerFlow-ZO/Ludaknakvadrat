'use strict';
// Feature-gated domestic HR draft preview. No persistence, signing, billing,
// registration, fiscalization, or external invoice delivery occurs here.
const H=require('../stripe-live-server.cjs'),D=require('../hr/hr-einvoice-draft.cjs');
const SB='https://flmjhgpofacfdetfvopr.supabase.co',PUB='sb_publishable_4Ma4XQlWSHYQfrb8N2i3Lg_Alvq8vcU';
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');const fail=(s,error)=>res.status(s).json({error});
 if(req.method!=='POST')return fail(405,'Metoda nije dopuštena.');
 if(req.headers.origin!==H.ORIGIN)return fail(403,'Nedopušteno podrijetlo.');
 if(process.env.VERCEL_ENV!=='production'||process.env.LNK_WORKSPACE_LIVE_ENABLED!=='true'||process.env.LNK_HR_DRAFT_PREVIEW_ENABLED!=='true')return fail(503,'HR nacrt još nije dostupan.');
 const b=req.body,auth=req.headers.authorization;
 if(!b||!H.uuid(b.tenant)||!['preview','xml'].includes(b.action)||JSON.stringify(b).length>80000)return fail(400,'Neispravan zahtjev.');
 try{
  if(!await H.user(auth))return fail(401,'Prijava je obvezna.');
  const r=await fetch(SB+'/rest/v1/rpc/lnk_live_list_my_workspaces_live',{method:'POST',headers:{apikey:PUB,Authorization:auth,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('Tenant lookup failed');const rows=await r.json();
  if(!Array.isArray(rows)||!rows.some(x=>x.tenant_id===b.tenant&&x.country_code==='HR'&&['owner','admin','accountant'].includes(x.member_role)))return fail(403,'HR radni prostor nije dostupan.');
  let draft;try{draft=D.normalize(b.document)}catch(e){return fail(400,e.message)}
  if(b.action==='xml')return res.status(200).json({content:D.toUblPreview(draft),filename:'NACRT-HR.xml',mime:'application/xml',status:'draft',submissionAllowed:false});
  return res.status(200).json({draft});
 }catch{return fail(502,'Pregled nije dostupan. Pokušajte ponovno.');}
};
