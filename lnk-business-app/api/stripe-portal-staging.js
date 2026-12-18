// TEST only: the customer is selected by an owner-scoped database RPC, never a request parameter.
const H=require('../stripe-staging-server.cjs');
const SB='https://hcunktpmkwrdmtksbqfo.supabase.co';
const PUB='sb_publishable_JERB9KNi26aKNEluTovFdg_4bgrIxoz';
const PORTAL_CONFIG='bpc_1Uo9raKpQgXbrb0c8klMjQdy';
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');const fail=(s,error)=>res.status(s).json({error});
 if(req.method!=='POST')return fail(405,'Method not allowed');
 const cfg=H.config();if(!cfg)return fail(503,'Testni portal ni aktiviran.');
 if(!H.uuid(req.body?.tenant))return fail(400,'Neveljavna zahteva.');
 try{
 const u=await H.user(req.headers.authorization);if(!u)return fail(401,'Prijava je obvezna.');
 const r=await fetch(SB+'/rest/v1/rpc/lnk_portal_customer_staging',{method:'POST',headers:{apikey:PUB,Authorization:req.headers.authorization,'Content-Type':'application/json'},body:JSON.stringify({p_tenant:req.body.tenant}),signal:AbortSignal.timeout(8000)});
 if(!r.ok)return fail(403,'Dostop ni dovoljen.');
 const customer=await r.json();if(!H.id(customer,'cus_'))return fail(403,'Samo lastnik naročnine.');
 const stripe=new H.StripeClient(cfg.key);
 const p=await stripe.call('billing_portal/sessions',{customer,configuration:PORTAL_CONFIG,return_url:H.ORIGIN+'/onboarding-staging.html'});
 if(p.customer!==customer||p.configuration!==PORTAL_CONFIG||!H.id(p.id,'bps_'))throw Error('Invalid portal response');
 const url=new URL(p.url);if(url.protocol!=='https:'||url.hostname!=='billing.stripe.com'||url.username||url.password||url.port)throw Error('Invalid portal URL');
 return res.status(200).json({url:url.href});
 }catch{return fail(502,'Testni portal trenutno ni na voljo.');}
};
