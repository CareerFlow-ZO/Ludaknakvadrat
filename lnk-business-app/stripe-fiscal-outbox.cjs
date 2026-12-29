'use strict';
// Offline-only contract for an eventual service-side fiscal review queue.
// An entry is NOT an invoice, fiscal registration, or permission to send one.
const {createHash}=require('node:crypto');
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Za-z0-9]+$').test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
function prepareCandidate(candidate, mapping){
 if(candidate?.state!=='card_payment_candidate')throw Error('No verified payment candidate');
 if(!uuid(mapping?.tenantId)||mapping.livemode!==true||candidate.livemode!==true||candidate.customerId!==mapping.customerId||candidate.subscriptionId!==mapping.subscriptionId)throw Error('Live billing mapping mismatch');
 if(!id(candidate.invoiceId,'in_')||!id(mapping.customerId,'cus_')||!id(mapping.subscriptionId,'sub_')||candidate.currency!=='eur'||!positive(candidate.amount)||candidate.idempotencyKey!=='stripe-invoice:'+candidate.invoiceId)throw Error('Invalid candidate');
 if(!Array.isArray(candidate.evidence)||!candidate.evidence.length||candidate.evidence.length>1000)throw Error('Invalid evidence');
 const payments=new Set(),charges=new Set();let amount=0;
 const evidence=candidate.evidence.map(p=>{
  if(!id(p.paymentId,'inpay_')||!id(p.chargeId,'ch_')||!positive(p.amount)||payments.has(p.paymentId)||charges.has(p.chargeId))throw Error('Invalid or duplicate payment');
  payments.add(p.paymentId);charges.add(p.chargeId);amount+=p.amount;
  return {paymentId:p.paymentId,chargeId:p.chargeId,amount:p.amount};
 }).sort((a,b)=>a.paymentId.localeCompare(b.paymentId));
 const hash=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
 if(amount!==candidate.amount||!Number.isSafeInteger(amount)||candidate.evidenceHash!==hash)throw Error('Evidence mismatch');
 return {p_invoice_id:candidate.invoiceId,p_tenant_id:mapping.tenantId,p_customer_id:mapping.customerId,p_subscription_id:mapping.subscriptionId,p_amount_cents:amount,p_evidence_hash:hash};
}
async function queueCandidate({candidate,mapping,reserve}){
 const params=prepareCandidate(candidate,mapping);if(typeof reserve!=='function')throw Error('Missing review store');
 const result=await reserve(params);
 // RPC response is intentionally narrow. A mismatch freezes the pipeline for review.
 if(!['queued','duplicate','conflict'].includes(result))throw Error('Unexpected review store result');
 return {state:result,submissionAllowed:false};
}
module.exports={prepareCandidate,queueCandidate};
