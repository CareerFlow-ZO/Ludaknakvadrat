// LIVE only: the customer is selected by an owner-scoped database RPC, never a request parameter.
const H=require('../stripe-live-server.cjs');
const SB='https://flmjhgpofacfdetfvopr.supabase.co';
const PUB='sb_publishable_4Ma4XQlWSHYQfrb8N2i3Lg_Alvq8vcU';
module.exports=async function(req,res){
 const PORTAL_CONFIG=process.env.LNK_STRIPE_LIVE_PORTAL_CONFIG;
 res.setHeader('Cache-Control','no-store');const fail=(s,error)=>res.status(s).json({error});
 if(req.headers.origin!==H.ORIGIN)return fail(403,'Origin not allowed');
 if(req.method!=='POST')return fail(405,'Method not allowed');
 const globalCfg=H.config(),pilotCfg=globalCfg?null:H.config(false,true);if((!globalCfg&&!pilotCfg)||!H.id(PORTAL_CONFIG,'bpc_'))return fail(503,'Produkcijski portal ni aktiviran.');
 if(!H.uuid(req.body?.tenant))return fail(400,'Neveljavna zahteva.');
 try{
 const u=await H.user(req.headers.authorization);if(!u)return fail(401,'Prijava je obvezna.');
 const cfg=globalCfg||(H.pilotUser(u)?pilotCfg:null);if(!cfg)return fail(403,'Portal še ni javno aktiviran.');
 const r=await fetch(SB+'/rest/v1/rpc/lnk_live_portal_customer_live',{method:'POST',headers:{apikey:PUB,Authorization:req.headers.authorization,'Content-Type':'application/json'},body:JSON.stringify({p_tenant:req.body.tenant}),signal:AbortSignal.timeout(8000)});
 if(!r.ok)return fail(403,'Dostop ni dovoljen.');
 const customer=await r.json();if(!H.id(customer,'cus_'))return fail(403,'Samo lastnik naročnine.');
 const stripe=new H.StripeClient(cfg.key);
 const p=await stripe.call('billing_portal/sessions',{customer,configuration:PORTAL_CONFIG,return_url:H.ORIGIN+'/onboarding-live.html'});
 if(p.customer!==customer||p.configuration!==PORTAL_CONFIG||!H.id(p.id,'bps_'))throw Error('Invalid portal response');
 const url=new URL(p.url);if(url.protocol!=='https:'||url.hostname!=='billing.stripe.com'||url.username||url.password||url.port)throw Error('Invalid portal URL');
 return res.status(200).json({url:url.href});
 }catch{return fail(502,'Produkcijski portal trenutno ni na voljo.');}
};
