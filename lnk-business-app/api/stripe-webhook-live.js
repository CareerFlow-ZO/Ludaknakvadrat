const H=require('../stripe-live-server.cjs');
const risk=require('../billing-risk.cjs');
const reminder=require('../trial-reminder.cjs');
const subtypes=new Set(['customer.subscription.trial_will_end','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','customer.subscription.paused','customer.subscription.resumed','invoice.paid','invoice.payment_failed','checkout.session.completed','checkout.session.async_payment_succeeded']);
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');if(req.method!=='POST')return res.status(405).end();
 const cfg=H.config(true);if(!cfg)return res.status(503).end();
 try{
 let chunks=[],size=0;for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>1024*1024)return res.status(413).end();chunks.push(b)}
 const raw=Buffer.concat(chunks);if(!H.verifyWebhook(raw,req.headers['stripe-signature'],cfg.webhook))return res.status(400).end();
 const e=JSON.parse(raw.toString('utf8'));if(e.livemode!==true||!H.id(e.id,'evt_')||!Number.isSafeInteger(e.created))return res.status(400).end();
 if(risk.TYPES.has(e.type)){
 const stripe=new H.StripeClient(cfg.key);
 const result=await risk.recordRisk(e,stripe,(name,params)=>H.rpc(cfg.service,name,params));
 // Merchant reviews/refunds/cancellations in Stripe; never automatically remove customer data or refund money.
 if(result.matched>0)console.warn('LNK billing risk: merchant review pending; count='+result.matched);
 return res.status(200).json({received:true,reviewRecorded:result.matched});
 }
 if(!subtypes.has(e.type))return res.status(200).json({ignored:true});
 const o=e.data?.object;if(!o)return res.status(400).end();
 let sid;if(e.type.startsWith('customer.subscription.'))sid=o.id;
 else if(e.type.startsWith('checkout.session.')){if(!['paid','no_payment_required'].includes(o.payment_status))return res.status(200).json({ignored:true});sid=o.subscription;}
 else sid=o.parent?.subscription_details?.subscription||o.subscription;
 if(!H.id(sid,'sub_'))return res.status(200).json({ignored:true});
 const stripe=new H.StripeClient(cfg.key);const s=await stripe.call('subscriptions/'+sid);
 if(s.id!==sid||!H.id(s.customer,'cus_')||s.items?.data?.length!==1)return res.status(200).json({ignored:true});
 const item=s.items.data[0],plan=H.planForPrice(item.price?.id);
 if(!plan||!H.validPrice(item.price,plan.plan,plan.interval)||!['incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused'].includes(s.status))return res.status(200).json({ignored:true});
 const end=item.current_period_end||s.current_period_end;const type=e.type.startsWith('customer.subscription.')?e.type:'customer.subscription.reconciled';
 const result=await H.rpc(cfg.service,'lnk_live_apply_subscription_event_live',{p_event_id:e.id,p_event_type:type,p_event_created_at:new Date(e.created*1000).toISOString(),p_customer_id:s.customer,p_subscription_id:s.id,p_plan_code:plan.plan,p_billing_interval:plan.interval,p_status:s.status,p_period_end:Number.isSafeInteger(end)?new Date(end*1000).toISOString():null});
 if(e.type==='customer.subscription.trial_will_end')await reminder.remind({stripe,subscription:s,event:e,plan,mapping:result});
 return res.status(200).json({received:true,result});
 }catch{console.warn('LNK live webhook processing failed');return res.status(500).end();}
};
module.exports.config={api:{bodyParser:false}};