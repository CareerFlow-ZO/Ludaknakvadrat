const test=require('node:test');
const assert=require('node:assert/strict');
const H=require('./stripe-live-server.cjs');
const checkout=require('./api/stripe-checkout-live.js');
const tenant='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',attempt='33333333-3333-4333-8333-333333333333',replacement='44444444-4444-4444-8444-444444444444';
const customer='cus_Test',old='cs_live_Old',newId='cs_live_New';
function harness(t,{status='expired',paymentStatus='unpaid',subscription=null,c=customer,mode='subscription',sid=old,retryResponse={attempt_id:replacement,customer_id:customer,session_id:null},allowed=true}={}){
 const calls=[];t.mock.method(globalThis,'fetch',async()=>{throw Error('Network disabled for unit test')});const mock=(key,fn)=>t.mock.method(H,key,fn);
 mock('config',()=>({key:'fake',service:'dummy'}));mock('user',async()=>allowed?{id:actor,email:'test@example.invalid'}:null);
 mock('checkoutTrial',async()=>({trial_status:'not_eligible'}));
 mock('rpc',async(_,name,p)=>{calls.push([name,p]);if(name.includes('reserve'))return[{attempt_id:attempt,customer_id:customer,session_id:old}];if(name.includes('retry'))return [retryResponse];if(name.includes('bind_session'))return newId;throw Error('Unexpected RPC');});
 const originalStripe=H.StripeClient;t.after(()=>{H.StripeClient=originalStripe});H.StripeClient=class {async call(path,p,idem){calls.push([path,p,idem]);if(path==='checkout/sessions/'+old)return {id:sid,status,livemode:true,mode,customer:c,payment_status:paymentStatus,subscription,url:'https://checkout.stripe.com/c/pay/fake'};if(path.startsWith('prices/'))return {id:H.PRICE.start.month[0],livemode:true,active:true,currency:'eur',unit_amount:2499,tax_behavior:'inclusive',recurring:{interval:'month',interval_count:1}};if(path==='checkout/sessions')return {id:newId,status:'open',livemode:true,mode:'subscription',customer,url:'https://checkout.stripe.com/c/pay/new'};throw Error('Unexpected Stripe call');}};
 const req={method:'POST',headers:{origin:H.ORIGIN,authorization:'Bearer test'},body:{tenant,plan:'start',interval:'month'}};
 const res={setHeader(){},status(s){this.code=s;return this},json(b){this.body=b;return this}};
 return {req,res,calls};
}
test('expired unpaid checkout rotates reservation and uses fresh idempotency key',async t=>{const{req,res,calls}=harness(t);await checkout(req,res);assert.equal(res.code,200);assert.equal(res.body.url,'https://checkout.stripe.com/c/pay/new');const retry=calls.find(x=>x[0].includes('retry'));assert.equal(retry[1].p_actor,actor);assert.equal(retry[1].p_session,old);assert.equal(calls.find(x=>x[0]==='checkout/sessions')[2],'lnk-live-checkout-'+replacement);});
test('open checkout reused without rotation',async t=>{const{req,res,calls}=harness(t,{status:'open'});await checkout(req,res);assert.equal(res.code,200);assert.equal(calls.some(x=>x[0].includes('retry')),false);});
for(const [name,opts] of [['completed',{status:'complete'}],['paid',{paymentStatus:'paid'}],['already subscribed',{subscription:'sub_Existing'}],['wrong customer',{c:'cus_Other'}],['other session',{sid:'cs_live_Other'}],['other mode',{mode:'payment'}]])test(name+' session cannot rotate',async t=>{const{req,res,calls}=harness(t,opts);await checkout(req,res);assert.equal(res.code,409);assert.equal(calls.some(x=>x[0].includes('retry')),false);});
test('bad retry mapping cannot create checkout',async t=>{const{req,res,calls}=harness(t,{retryResponse:{attempt_id:attempt,customer_id:customer,session_id:null}});await checkout(req,res);assert.equal(res.code,502);assert.equal(calls.some(x=>x[0]==='checkout/sessions'),false);});
test('unauthenticated requests cannot reserve',async t=>{const{req,res,calls}=harness(t,{allowed:false});await checkout(req,res);assert.equal(res.code,401);assert.equal(calls.length,0);});
