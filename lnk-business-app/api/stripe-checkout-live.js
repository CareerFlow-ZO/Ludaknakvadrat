const H=require('../stripe-live-server.cjs');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');const fail=(code,error)=>res.status(code).json({error});
 if(req.headers.origin!==H.ORIGIN)return fail(403,'Origin not allowed');
 if(req.method!=='POST')return fail(405,'Method not allowed');
 const globalCfg=H.config(),pilotCfg=globalCfg?null:H.config(false,true);if(!globalCfg&&!pilotCfg)return fail(503,'Stripe Live ni aktiviran.');
 const b=req.body;if(!b||!H.uuid(b.tenant)||typeof b.plan!=='string'||typeof b.interval!=='string')return fail(400,'Neveljavna zahteva.');
 const chosen=H.choice(b.plan,b.interval);if(!chosen)return fail(400,'Neveljaven paket.');
 try{
 const u=await H.user(req.headers.authorization);if(!u)return fail(401,'Prijava je obvezna.');
 const cfg=globalCfg||(H.pilotUser(u)?pilotCfg:null);if(!cfg)return fail(403,'Spletno plačilo še ni javno aktivirano.');
 const trial=await H.checkoutTrial(req.headers.authorization,b.tenant);
 if(!trial)return fail(403,'Dostop ni dovoljen.');
 if(!['trial','expired','not_eligible'].includes(trial.trial_status))return fail(503,'Preizkusa ni mogoče preveriti.');
 const applyLaunch=H.launchEligible(trial,b.interval);
 let [a]=await H.rpc(cfg.service,'lnk_live_checkout_reserve_live',{p_tenant:b.tenant,p_actor:u.id,p_plan:b.plan,p_interval:b.interval});if(!a||!H.uuid(a.attempt_id))return fail(403,'Dostop ni dovoljen.');
 const stripe=new H.StripeClient(cfg.key);let c=a.customer_id;
 if(a.session_id){
 const existing=await stripe.call('checkout/sessions/'+a.session_id);const url=existing.id===a.session_id?H.sessionURL(existing,c):null;
 if(url)return res.status(200).json({url});
 if(existing.id!==a.session_id||existing.livemode!==true||existing.customer!==c||existing.mode!=='subscription'||existing.status!=='expired'||existing.subscription||existing.payment_status!=='unpaid')return fail(409,'Produkcijska seja je že zaključena ali je potrebna uskladitev.');
 const [next]=await H.rpc(cfg.service,'lnk_live_checkout_retry_expired_live',{p_tenant:b.tenant,p_actor:u.id,p_attempt:a.attempt_id,p_session:a.session_id,p_customer:c});
 if(!next||!H.uuid(next.attempt_id)||next.customer_id!==c||next.session_id!==null||next.attempt_id===a.attempt_id)throw Error('Retry mapping invalid');
 a=next;
 }
 const p=await stripe.call('prices/'+chosen[0]);if(!H.validPrice(p,b.plan,b.interval))return fail(503,'Produkcijska cena ni veljavna.');
 const discount={};
 if(applyLaunch){
 const coupon=await stripe.call('coupons/LNK50?expand%5B%5D=applies_to');
 if(!H.validLaunchCoupon(coupon,p.product))return fail(503,'Promocije trenutno ni mogoče potrditi. Plačilo ni bilo izvedeno.');
 discount['discounts[0][coupon]']='LNK50';
 }
 if(!c){
 const customer=await stripe.call('customers',{description:'LNK BUSINESS tenant '+b.tenant,email:u.email,'metadata[app]':'lnk_business','metadata[tenant_id]':b.tenant},'lnk-live-customer-'+a.attempt_id);
 if(!H.id(customer.id,'cus_'))throw Error('Invalid live customer');
 c=await H.rpc(cfg.service,'lnk_live_checkout_bind_customer_live',{p_tenant:b.tenant,p_attempt:a.attempt_id,p_customer:customer.id});
 }
 if(!H.id(c,'cus_'))throw Error('Invalid mapping');
 const session=await stripe.call('checkout/sessions',{
 ...discount,...H.trialCheckoutParams(trial),integration_identifier:'lnk_business_checkout_qtxrmkva',mode:'subscription',customer:c,'metadata[app]':'lnk_business','metadata[tenant_id]':b.tenant,'subscription_data[metadata][app]':'lnk_business','subscription_data[metadata][tenant_id]':b.tenant,'line_items[0][price]':chosen[0],'line_items[0][quantity]':'1',
 'automatic_tax[enabled]':'true','tax_id_collection[enabled]':'true',billing_address_collection:'required',
 'customer_update[address]':'auto','customer_update[name]':'auto',success_url:H.ORIGIN+'/onboarding-live.html?checkout=success',
 cancel_url:H.ORIGIN+'/onboarding-live.html?checkout=cancel'
 },'lnk-live-checkout-'+a.attempt_id);
 const url=H.sessionURL(session,c);if(!url)throw Error('Invalid Checkout response');
 await H.rpc(cfg.service,'lnk_live_checkout_bind_session_live',{p_tenant:b.tenant,p_attempt:a.attempt_id,p_session:session.id});
 return res.status(200).json({url});
 }catch(e){return fail(e.status===403?403:e.status===400?409:502,'Produkcijski checkout ni na voljo. Preverite vlogo, obstoječo sejo in konfiguracijo.');}
};