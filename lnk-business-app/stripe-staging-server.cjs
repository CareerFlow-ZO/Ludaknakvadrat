// Server-only helpers for the dedicated LNK BUSINESS staging database.
const crypto=require('node:crypto');
const ORIGIN='https://lnk-business-saas-git-lnk-business-comp-2fc716-ludak-na-kvadrat.vercel.app';
const SB='https://hcunktpmkwrdmtksbqfo.supabase.co';
const PUB='sb_publishable_JERB9KNi26aKNEluTovFdg_4bgrIxoz';
const PRICE=Object.freeze({
 start:{month:['price_1UotsGKpQgXbrb0cbLj8fWEy',2499],year:['price_1UotsNKpQgXbrb0c7SHClEz4',26999]},
 pro:{month:['price_1UotsOKpQgXbrb0ceCMV7c2c',4599],year:['price_1UotsPKpQgXbrb0cbccsB9aa',49999]},
 gastro:{month:['price_1UotsPKpQgXbrb0cSsZXy7yg',5999],year:['price_1UotsQKpQgXbrb0cuhiKR4oY',64999]},
 accounting_pro:{month:['price_1UkB9EKpQgXbrb0c0LzngVWA',3990]},
 all_in_one:{month:['price_1UkB9BKpQgXbrb0clziGWUfV',7990]}
});
// Preserve webhook reconciliation for existing staging subscriptions on retired checkout prices.
const LEGACY_PRICE=Object.freeze({"price_1UkB8wKpQgXbrb0cjTau8qiY":{"plan":"start","interval":"month"},"price_1UkB9aKpQgXbrb0cTOGPrnlr":{"plan":"start","interval":"year"},"price_1UkB98KpQgXbrb0cRqHvUcqz":{"plan":"pro","interval":"month"},"price_1UkB9TKpQgXbrb0cRcgjOtbT":{"plan":"pro","interval":"year"},"price_1UkB9IKpQgXbrb0ceV3oaV4V":{"plan":"gastro","interval":"month"},"price_1UkB9WKpQgXbrb0cNI1UK8CL":{"plan":"gastro","interval":"year"}});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Za-z0-9]+$').test(v);
function config(){
 const key=process.env.LNK_STRIPE_TEST_KEY, service=process.env.LNK_STAGING_BILLING_BRIDGE_KEY, webhook=process.env.LNK_STRIPE_WEBHOOK_SECRET;
 if(process.env.VERCEL_ENV!=='preview'||process.env.LNK_STRIPE_STAGING_ENABLED!=='true'||!/^rk_test_[A-Za-z0-9]+$/.test(key||'')||!/^[a-f0-9]{64}$/.test(service||'')||!/^whsec_[A-Za-z0-9]+$/.test(webhook||''))return null;
 return {key,service,webhook};
}
class StripeClient{
 constructor(key){this.key=key}
 async call(path,params,idem){
 const headers={Authorization:'Bearer '+this.key,'Stripe-Version':'2026-11-18.endive'};
 if(idem)headers['Idempotency-Key']=idem;
 if(params)headers['Content-Type']='application/x-www-form-urlencoded';
 const r=await fetch('https://api.stripe.com/v1/'+path,{method:params?'POST':'GET',headers,body:params?new URLSearchParams(params):undefined,signal:AbortSignal.timeout(12000)});
 if(!r.ok){console.warn('Stripe test API status '+r.status);throw Error('Stripe connection unavailable')}
 const v=await r.json();if(v.livemode!==false)throw Error('Test object required');return v;
 }
}
async function user(auth){
 if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(auth))return null;
 const r=await fetch(SB+'/auth/v1/user',{headers:{apikey:PUB,Authorization:auth},signal:AbortSignal.timeout(8000)});
 if(!r.ok)return null;const u=await r.json();return uuid(u.id)&&u.email_confirmed_at?u:null;
}
async function rpc(service,name,data){
 const r=await fetch(SB+'/functions/v1/lnk-billing-bridge-staging',{method:'POST',headers:{'x-lnk-bridge-key':service,'Content-Type':'application/json'},body:JSON.stringify({rpc:name,params:data}),signal:AbortSignal.timeout(8000)});
 if(!r.ok){const e=Error('Database operation rejected');e.status=r.status;throw e;}return r.json();
}
function verifyWebhook(raw,header,secret,now=Math.floor(Date.now()/1000)){
 if(!Buffer.isBuffer(raw)||typeof header!=='string'||header.length>4000)return false;
 const values=header.split(',').map(p=>p.split('='));
 const timestamps=values.filter(p=>p[0]==='t').map(p=>p[1]);if(timestamps.length!==1||!/^\d+$/.test(timestamps[0]))return false;
 const t=Number(timestamps[0]);if(Math.abs(now-t)>300)return false;
 const expected=crypto.createHmac('sha256',secret).update(timestamps[0]+'.').update(raw).digest();
 return values.filter(p=>p[0]==='v1'&&/^[0-9a-f]{64}$/.test(p[1])).some(p=>crypto.timingSafeEqual(expected,Buffer.from(p[1],'hex')));
}
function choice(plan,interval){return Object.hasOwn(PRICE,plan)&&Object.hasOwn(PRICE[plan],interval)?PRICE[plan][interval]:null}
function validPrice(p,plan,interval){const x=choice(plan,interval);return !!x&&p.id===x[0]&&p.livemode===false&&p.active===true&&p.currency==='eur'&&p.unit_amount===x[1]&&p.tax_behavior===(['start','pro','gastro'].includes(plan)?'inclusive':'exclusive')&&p.recurring?.interval===interval&&p.recurring?.interval_count===1}
function planForPrice(p){for(const [plan,intervals] of Object.entries(PRICE))for(const [interval,x] of Object.entries(intervals))if(p===x[0])return {plan,interval};return Object.hasOwn(LEGACY_PRICE,p)?LEGACY_PRICE[p]:null;}
function sessionURL(s,c){if(s.livemode!==false||s.customer!==c||s.mode!=='subscription'||s.status!=='open'||!id(s.id,'cs_test_'))return null;try{const u=new URL(s.url);return u.protocol==='https:'&&u.hostname==='checkout.stripe.com'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}}
module.exports={ORIGIN,PRICE,uuid,id,config,StripeClient,user,rpc,verifyWebhook,choice,validPrice,planForPrice,sessionURL};