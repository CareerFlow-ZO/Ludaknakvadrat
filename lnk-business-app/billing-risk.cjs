'use strict';
const TYPES=new Set(['charge.refunded','charge.dispute.created','radar.early_fraud_warning.created']);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Za-z0-9]+$').test(v);
const objectId=v=>typeof v==='string'?v:v?.id;
async function resolveRisk(event,stripe){
 if(event.livemode!==true||!TYPES.has(event.type)||!id(event.id,'evt_')||!Number.isSafeInteger(event.created))throw Error('Invalid risk event');
 const o=event.data?.object;if(!o)throw Error('Missing risk object');
 const charge=event.type==='charge.refunded'?o.id:objectId(o.charge);
 if(!id(charge,'ch_'))throw Error('Invalid charge');
 let pi=objectId(o.payment_intent);
 if(!pi){const c=await stripe.call('charges/'+charge);if(c.id!==charge)throw Error('Invalid charge response');pi=objectId(c.payment_intent);}
 if(!pi)return {charge,pairs:[]};
 if(!id(pi,'pi_'))throw Error('Invalid payment intent');
 const invoices=new Set();let cursor;
 for(let page=0;;page++){
  if(page>=10)throw Error('Risk pagination exceeds bound');
  const q=new URLSearchParams({'payment[type]':'payment_intent','payment[payment_intent]':pi,status:'paid',limit:'100'});
  if(cursor)q.set('starting_after',cursor);
  const list=await stripe.list('invoice_payments?'+q);if(!Array.isArray(list.data)||typeof list.has_more!=='boolean')throw Error('Invalid invoice payments response');
  for(const p of list.data){if(p.livemode!==true||p.status!=='paid'||objectId(p.payment?.payment_intent)!==pi||!id(objectId(p.invoice),'in_'))throw Error('Invalid invoice payment');invoices.add(objectId(p.invoice));}
  if(!list.has_more)break;const next=list.data.at(-1)?.id;if(!id(next,'inpay_')||next===cursor)throw Error('Invalid pagination');cursor=next;
 }
 const pairs=new Map();
 for(const inv of invoices){const i=await stripe.call('invoices/'+inv);if(i.id!==inv)throw Error('Invalid invoice');if(i.parent?.type!=='subscription_details')continue;
  const sid=objectId(i.parent.subscription_details?.subscription),customer=objectId(i.customer);if(!id(sid,'sub_')||!id(customer,'cus_'))throw Error('Invalid invoice subscription');
  pairs.set(sid+'|'+customer,{subscription:sid,customer});
 }
 return {charge,pairs:[...pairs.values()]};
}
async function recordRisk(event,stripe,rpc){const {charge,pairs}=await resolveRisk(event,stripe);if(!pairs.length)return {matched:0};const n=await rpc('lnk_live_record_billing_risk',{p_event_id:event.id,p_event_type:event.type,p_created_at:new Date(event.created*1000).toISOString(),p_charge_id:charge,p_pairs:pairs});if(!Number.isInteger(n)||n<0)throw Error('Risk recording failed');return {matched:n};}
module.exports={TYPES,resolveRisk,recordRisk};
