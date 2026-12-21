const H=require('../stripe-live-server.cjs');
const D=require('../einvoice-draft.cjs');
const SB='https://flmjhgpofacfdetfvopr.supabase.co', PUB='sb_publishable_4Ma4XQlWSHYQfrb8N2i3Lg_Alvq8vcU';
async function rpc(auth,name,params){
 const r=await fetch(SB+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:PUB,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(params),signal:AbortSignal.timeout(8000)});
 if(!r.ok){const e=Error('RPC rejected');e.status=r.status;throw e;}return r.json();
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');const fail=(code,error)=>res.status(code).json({error});
 if(req.method!=='POST')return fail(405,'Method not allowed');
 if(req.headers.origin!==H.ORIGIN)return fail(403,'Origin not allowed');
 if(process.env.VERCEL_ENV!=='production'||process.env.LNK_WORKSPACE_LIVE_ENABLED!=='true')return fail(503,'Delovni prostor ni na voljo.');
 const b=req.body,auth=req.headers.authorization;
 if(!b||!H.uuid(b.tenant)||!['list','save','export','history','issuer_get','issuer_save'].includes(b.action)||JSON.stringify(b).length>80000)return fail(400,'Neveljavna zahteva.');
 try{
 if(!await H.user(auth))return fail(401,'Prijava je obvezna.');
 const ws=await rpc(auth,'lnk_live_list_my_workspaces_live',{});
 if(!ws.some(w=>w.tenant_id===b.tenant&&['owner','admin','accountant'].includes(w.member_role)))return fail(403,'Dostop ni dovoljen.');
 const p={p_tenant:b.tenant};
 if(b.action==='issuer_get'){const rows=await rpc(auth,'lnk_live_einvoice_issuer_get',p);return res.status(200).json({profile:rows[0]?.profile??null});}
 if(b.action==='issuer_save'){
  if(!ws.some(w=>w.tenant_id===b.tenant&&w.member_role==='owner'))return fail(403,'Samo lastnik lahko spremeni podatke izdajatelja.');
  let profile;try{profile=D.normalizeIssuer(b.profile)}catch(e){return fail(400,e.message)}
  const rows=await rpc(auth,'lnk_live_einvoice_issuer_save',{...p,p_profile:profile});
  if(!rows[0])throw Error('Profile not saved');return res.status(200).json({profile:rows[0].profile});
 }
 if(b.action==='list'){const offset=b.offset??0;if(!Number.isInteger(offset)||offset<0||offset>100000)return fail(400,'Neveljavna stran.');return res.status(200).json({drafts:await rpc(auth,'lnk_live_einvoice_list',{...p,p_offset:offset})});}
 if(b.action==='history'){
  const before=b.before??null;if(!H.uuid(b.id)||(before!==null&&(!Number.isInteger(before)||before<1||before>2147483647)))return fail(400,'Neveljavna različica.');
  const rows=await rpc(auth,'lnk_live_einvoice_history',{...p,p_id:b.id,p_before:before});
  if(!Array.isArray(rows))throw Error('Invalid history result');
  return res.status(200).json({history:rows.slice(0,50),nextBefore:rows.length>50?rows[49].revision:null});
 }
 if(b.action==='save'){
  if(b.id!=null&&(!H.uuid(b.id)||!Number.isInteger(b.revision)||b.revision<1)||b.id==null&&b.revision!=null)return fail(400,'Neveljavna različica.');
  let document;try{document=D.normalize(b.document)}catch(e){return fail(400,e.message)}
  const rows=await rpc(auth,'lnk_live_einvoice_save',{...p,p_document:document,p_id:b.id??null,p_revision:b.revision??null});
  return res.status(200).json({draft:rows[0]});
 }
 if(!H.uuid(b.id)||!['xml','csv','json'].includes(b.format))return fail(400,'Neveljavna oblika.');
 const [row]=await rpc(auth,'lnk_live_einvoice_get',{...p,p_id:b.id});if(!row)return fail(404,'Osnutek ni na voljo.');
 const content=b.format==='xml'?D.toXml(row.document,row.id):b.format==='csv'?D.toCsv(row.document,row.id):JSON.stringify(D.accountingDraft(row.document,b.tenant,row.id,row.revision),null,2);
 return res.status(200).json({content,filename:'OSNUTEK-'+row.id+'.'+b.format,mime:b.format==='xml'?'application/xml':b.format==='csv'?'text/csv':'application/json'});
 }catch(e){return fail(e.status===403?403:e.status===409?409:502,'Osnutka ni mogoče obdelati. Preverite dostop ali ponovno naložite seznam.');}
};
