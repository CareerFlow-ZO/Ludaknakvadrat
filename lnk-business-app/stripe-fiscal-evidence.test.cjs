const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inspectPaidInvoice}=require('./stripe-fiscal-evidence.cjs');
function fixture(){
 const i={id:'in_A',livemode:false,customer:'cus_A',parent:{type:'subscription_details',subscription_details:{subscription:'sub_A'}},status:'paid',currency:'eur',amount_paid:2499,amount_remaining:0,total:2499,amount_overpaid:0};
 const p={id:'inpay_A',livemode:false,status:'paid',invoice:'in_A',currency:'eur',amount_paid:2499,payment:{type:'payment_intent',payment_intent:'pi_A'}};
 const pi={id:'pi_A',livemode:false,customer:'cus_A',status:'succeeded',latest_charge:'ch_A'};
 const c={id:'ch_A',customer:'cus_A',livemode:false,currency:'eur',status:'succeeded',paid:true,captured:true,refunded:false,disputed:false,amount_refunded:0,amount_captured:2499,payment_intent:'pi_A',payment_method_details:{type:'card'}};
 const rows=[p],calls=[];const stripe={call:async path=>{calls.push(path);return {'invoices/in_A':i,'payment_intents/pi_A':pi,'charges/ch_A':c}[path]},list:async()=>({data:rows,has_more:false})};
 const run=()=>inspectPaidInvoice({stripe,invoiceId:'in_A',subscriptionId:'sub_A',customerId:'cus_A'});
 return {i,p,pi,c,rows,calls,run};
}
test('card evidence and invoice key stable across retries',async()=>{const f=fixture();const a=await f.run(),b=await f.run();assert.equal(a.state,'card_payment_candidate');assert.equal(a.amount,2499);assert.equal(a.idempotencyKey,'stripe-invoice:in_A');assert.deepEqual(a,b)});
test('zero trial does not create cash evidence',async()=>{const f=fixture();f.i.amount_paid=0;f.i.total=0;assert.equal((await f.run()).state,'no_cash_received');assert.equal(f.calls.length,1)});
for(const [name,mutate] of [
 ['paid nonzero invoice without cash evidence',f=>f.i.amount_paid=0],['SEPA',f=>f.c.payment_method_details.type='sepa_debit'],['Revolut unknown',f=>f.c.payment_method_details.type='revolut_pay'],
 ['out of band',f=>f.rows.pop()],['credit balance',f=>f.p.payment.type='payment_record'],
 ['refund',f=>f.c.amount_refunded=1],['dispute',f=>f.c.disputed=true],
 ['partly allocated',f=>f.c.amount_captured=5000],['overpaid',f=>f.i.amount_overpaid=1],
 ['duplicate payment',f=>f.rows.push({...f.p})],['duplicate charge',f=>f.rows.push({...f.p,id:'inpay_B'})],
 ['partial payment evidence',f=>{f.p.amount_paid=100;f.c.amount_captured=100}],['wrong currency',f=>f.p.currency='usd'],
 ['wrong charge customer',f=>f.c.customer='cus_B'],['unpaid',f=>f.i.status='open'],['missing capture',f=>f.c.captured=false]
])test(name+' goes to review',async()=>{const f=fixture();mutate(f);assert.equal((await f.run()).state,'review')});
test('cross-tenant invoice rejected',async()=>{const f=fixture();f.i.customer='cus_B';await assert.rejects(f.run,/ownership mismatch/)});
test('live invoice not accepted in test mode',async()=>{const f=fixture();f.i.livemode=true;await assert.rejects(f.run,/ownership mismatch/)});
