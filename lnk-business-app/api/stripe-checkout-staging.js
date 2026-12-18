const H=require('../stripe-staging-server.cjs');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');const fail=(code,error)=>res.status(code).json({error});
 if(req.method!=='POST')return fail(405,'Method not allowed');
 const cfg=H.config();if(!cfg)return fail(503,'Stripe test ni aktiviran.');
 const b=req.body;if(!b||!H.uuid(b.tenant)||typeof b.plan!=='string'||typeof b.interval!=='string')return fail(400,'Neveljavna zahteva.');
 const chosen=H.choice(b.plan,b.interval);if(!chosen)return fail(400,'Neveljaven paket.');
 try{
 const u=await H.user(req.headers.authorization);if(!u)return fail(401,'Prijava je obvezna.');
 const [a]=await H.rpc(cfg.service,'lnk_checkout_reserve_staging',{p_tenant:b.tenant,p_actor:u.id,p_plan:b.plan,p_interval:b.interval});if(!a||!H.uuid(a.attempt_id))return fail(403,'Dostop ni dovoljen.');
 const stripe=new H.StripeClient(cfg.key);let c=a.customer_id;
 if(a.session_id){
 const existing=await stripe.call('checkout/sessions/'+a.session_id);const url=H.sessionURL(existing,c);
 return url?res.status(200).json({url}):fail(409,'Testna seja je zaključena ali potekla. Potrebna je uskladitev.');
 }
 const p=await stripe.call('prices/'+chosen[0]);if(!H.validPrice(p,b.plan,b.interval))return fail(503,'Testna cena ni veljavna.');
 if(!c){
 const customer=await stripe.call('customers',{description:'LNK BUSINESS QA tenant '+b.tenant},'lnk-staging-customer-'+a.attempt_id);
 if(!H.id(customer.id,'cus_'))throw Error('Invalid test customer');
 c=await H.rpc(cfg.service,'lnk_checkout_bind_customer_staging',{p_tenant:b.tenant,p_attempt:a.attempt_id,p_customer:customer.id});
 }
 if(!H.id(c,'cus_'))throw Error('Invalid mapping');
 const session=await stripe.call('checkout/sessions',{
 mode:'subscription',customer:c,'line_items[0][price]':chosen[0],'line_items[0][quantity]':'1',
 'automatic_tax[enabled]':'true','tax_id_collection[enabled]':'true',billing_address_collection:'required',
 'customer_update[address]':'auto','customer_update[name]':'auto',success_url:H.ORIGIN+'/onboarding-staging.html?checkout=success',
 cancel_url:H.ORIGIN+'/onboarding-staging.html?checkout=cancel'
 },'lnk-staging-checkout-'+a.attempt_id);
 const url=H.sessionURL(session,c);if(!url)throw Error('Invalid Checkout response');
 await H.rpc(cfg.service,'lnk_checkout_bind_session_staging',{p_tenant:b.tenant,p_attempt:a.attempt_id,p_session:session.id});
 return res.status(200).json({url});
 }catch(e){return fail(e.status===403?403:e.status===400?409:502,'Testni checkout ni na voljo. Preverite vlogo, obstoječo sejo in konfiguracijo.');}
};