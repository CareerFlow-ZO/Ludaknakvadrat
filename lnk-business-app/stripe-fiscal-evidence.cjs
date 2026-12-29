'use strict';
// Read-only preflight: classify Stripe payment evidence for merchant fiscal review.
// Does not issue invoices, send FURS requests, or authorize production billing.
// All identifiers must come from authenticated Stripe API responses.
const {createHash}=require('node:crypto');
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Za-z0-9]+$').test(v);
const ref=v=>typeof v==='string'?v:v?.id;
const cents=n=>Number.isSafeInteger(n)&&n>=0;
const review=(reason)=>({state:'review',reason});
async function inspectPaidInvoice({stripe,invoiceId,subscriptionId,customerId,livemode=false}){
 if(!id(invoiceId,'in_')||!id(subscriptionId,'sub_')||!id(customerId,'cus_'))throw Error('Invalid invoice identity');
 const i=await stripe.call('invoices/'+invoiceId);
 if(i.id!==invoiceId||i.livemode!==livemode||ref(i.customer)!==customerId||i.parent?.type!=='subscription_details'||ref(i.parent.subscription_details?.subscription)!==subscriptionId)throw Error('Invoice ownership mismatch');
 if(i.status!=='paid'||i.currency!=='eur'||!cents(i.amount_paid)||!cents(i.amount_remaining)||!cents(i.total))return review('invoice_not_reconciled');
 if(i.amount_paid===0)return i.total===0&&i.amount_remaining===0?{state:'no_cash_received',reason:'zero_payment'}:review('unreconciled_zero_payment');
 if(i.amount_remaining!==0||i.amount_paid!==i.total||i.amount_overpaid>0)return review('invoice_amount_mismatch');
 let cursor;const payments=new Set(),charges=new Set();let total=0;const evidence=[];
 for(let page=0;page<10;page++){
  const q=new URLSearchParams({invoice:invoiceId,status:'paid',limit:'100'});if(cursor)q.set('starting_after',cursor);
  const list=await stripe.list('invoice_payments?'+q);
  if(!Array.isArray(list.data)||typeof list.has_more!=='boolean')throw Error('Invalid invoice payment list');
  for(const p of list.data){
   if(p.livemode!==livemode||p.status!=='paid'||ref(p.invoice)!==invoiceId||!id(p.id,'inpay_')||payments.has(p.id)||p.currency!=='eur'||!cents(p.amount_paid)||p.amount_paid===0)return review('invalid_payment_evidence');
   payments.add(p.id);
   let c;
   if(p.payment?.type==='payment_intent'){
    const piId=ref(p.payment.payment_intent);if(!id(piId,'pi_'))return review('missing_payment_intent');
    const pi=await stripe.call('payment_intents/'+piId);
    if(pi.id!==piId||pi.livemode!==livemode||ref(pi.customer)!==customerId||pi.status!=='succeeded'||!id(ref(pi.latest_charge),'ch_'))return review('unverified_payment_intent');
    c=await stripe.call('charges/'+ref(pi.latest_charge));
    if(c.id!==ref(pi.latest_charge)||ref(c.payment_intent)!==piId)return review('charge_identity_mismatch');
   }else if(p.payment?.type==='charge'){
    const chargeId=ref(p.payment.charge);if(!id(chargeId,'ch_'))return review('missing_charge');
    c=await stripe.call('charges/'+chargeId);if(c.id!==chargeId)return review('charge_identity_mismatch');
   }else return review('unsupported_payment_source');
   if(!id(c.id,'ch_')||charges.has(c.id)||c.livemode!==livemode||ref(c.customer)!==customerId||c.currency!=='eur'||c.status!=='succeeded'||c.paid!==true||c.captured!==true||c.refunded!==false||c.disputed!==false||c.amount_refunded!==0||c.amount_captured!==p.amount_paid)return review('charge_not_reconciled');
   // Only the actual charge's method, not a checkout preference or payout, is evidence.
   if(c.payment_method_details?.type!=='card')return review('non_card_method_requires_policy');
   charges.add(c.id);total+=p.amount_paid;if(!Number.isSafeInteger(total))return review('amount_overflow');
   evidence.push({paymentId:p.id,chargeId:c.id,amount:p.amount_paid});
  }
  if(!list.has_more){
   if(total!==i.amount_paid||!evidence.length)return review('missing_or_partial_payment_evidence');
   evidence.sort((a,b)=>a.paymentId.localeCompare(b.paymentId));
   // Stable invoice-level key across retries and event IDs. Durable unique constraint
   // is still required before this evidence can be used by a fiscal outbox.
   return {state:'card_payment_candidate',livemode,idempotencyKey:'stripe-invoice:'+invoiceId,
      evidenceHash:createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),invoiceId,subscriptionId,customerId,amount:total,currency:'eur',evidence};
  }
  const next=list.data.at(-1)?.id;if(!id(next,'inpay_')||next===cursor)throw Error('Invalid pagination');cursor=next;
 }
 return review('pagination_limit');
}
module.exports={inspectPaidInvoice};
