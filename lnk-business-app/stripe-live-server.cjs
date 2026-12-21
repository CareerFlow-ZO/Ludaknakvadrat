// Server-only helpers for the existing LNK BUSINESS production database.
const crypto=require('node:crypto');
const reminder=require('./trial-reminder.cjs');
const ORIGIN='https://app.lnkbusiness.eu';
const SB='https://flmjhgpofacfdetfvopr.supabase.co';
const PUB='sb_publishable_4Ma4XQlWSHYQfrb8N2i3Lg_Alvq8vcU';
const PRICE=Object.freeze({
 start:{month:['price_1UoB9BKpQgXbrb0cr2bMsP9w',2499],year:['price_1UoB9eKpQgXbrb0cA1uQDuQK',26999]},
 pro:{month:['price_1UoB6oKpQgXbrb0cHlpMYzjZ',4599],year:['price_1UoB7XKpQgXbrb0ccazfiFN5',49999]},
 gastro:{month:['price_1UoB3lKpQgXbrb0cNBWIeemf',5999],year:['price_1UoB5CKpQgXbrb0cEVHPGaCe',64999]}
});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const id=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Za-z0-9]+$').test(v);
function pilotUser(u){const email=process.env.LNK_STRIPE_LIVE_PILOT_EMAIL;return process.env.LNK_STRIPE_LIVE_PILOT_ENABLED==='true'&&typeof email==='string'&&email.length>3&&!!u?.email_confirmed_at&&typeof u.email==='string'&&u.email.trim().toLowerCase()===email.trim().toLowerCase();}
function config(webhookOnly=false,pilot=false){
 const key=process.env.LNK_STRIPE_LIVE_KEY, service=process.env.LNK_LIVE_BILLING_BRIDGE_KEY, webhook=process.env.LNK_STRIPE_LIVE_WEBHOOK_SECRET;
 if(process.env.VERCEL_ENV!=='production'||process.env.LNK_STRIPE_LIVE_WEBHOOK_ENABLED!=='true'||(!webhookOnly&&(!reminder.configured()||(process.env.LNK_STRIPE_LIVE_ENABLED!=='true'&&!(pilot&&process.env.LNK_STRIPE_LIVE_PILOT_ENABLED==='true'&&!!process.env.LNK_STRIPE_LIVE_PILOT_EMAIL))||process.env.LNK_WORKSPACE_LIVE_ENABLED!=='true'||!id(process.env.LNK_STRIPE_LIVE_PORTAL_CONFIG,'bpc_')))||!/^rk_live_[A-Za-z0-9]+$/.test(key||'')||!/^[a-f0-9]{64}$/.test(service||'')||!/^whsec_[A-Za-z0-9]+$/.test(webhook||''))return null;
 return {key,service,webhook};
}
class StripeClient{
 constructor(key){this.key=key}
 async call(path,params,idem){
 const headers={Authorization:'Bearer '+this.key,'Stripe-Version':'2026-12-16.endive'};
 if(idem)headers['Idempotency-Key']=idem;
 if(params)headers['Content-Type']='application/x-www-form-urlencoded';
 const r=await fetch('https://api.stripe.com/v1/'+path,{method:params?'POST':'GET',headers,body:params?new URLSearchParams(params):undefined,signal:AbortSignal.timeout(12000)});
 if(!r.ok){console.warn('Stripe Live API status '+r.status);throw Error('Stripe connection unavailable')}
 const v=await r.json();if(v.livemode!==true)throw Error('Live object required');return v;
 }
 async list(path){
 if(typeof path!=='string'||!path.startsWith('invoice_payments?'))throw Error('Unsupported Stripe list');
 const r=await fetch('https://api.stripe.com/v1/'+path,{headers:{Authorization:'Bearer '+this.key,'Stripe-Version':'2026-12-16.endive'},signal:AbortSignal.timeout(12000)});
 if(!r.ok){console.warn('Stripe Live list status '+r.status);throw Error('Stripe connection unavailable');}
 const v=await r.json();if(v.object!=='list'||!Array.isArray(v.data)||v.data.some(x=>x.livemode!==true))throw Error('Live list required');return v;
 }
}
async function user(auth){
 if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(auth))return null;
 const r=await fetch(SB+'/auth/v1/user',{headers:{apikey:PUB,Authorization:auth},signal:AbortSignal.timeout(8000)});
 if(!r.ok)return null;const u=await r.json();return uuid(u.id)&&u.email_confirmed_at?u:null;
}
async function rpc(service,name,data){
 const r=await fetch(SB+'/functions/v1/lnk-billing-bridge-live',{method:'POST',headers:{'x-lnk-bridge-key':service,'Content-Type':'application/json'},body:JSON.stringify({rpc:name,params:data}),signal:AbortSignal.timeout(8000)});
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
// The existing trial record is eligibility only. Stripe starts the actual 14-day card-backed trial.
async function checkoutTrial(auth,tenant){
 const r=await fetch(SB+'/rest/v1/rpc/lnk_live_list_my_workspaces_live',{method:'POST',headers:{apikey:PUB,Authorization:auth,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Trial verification unavailable');
 const rows=await r.json();return Array.isArray(rows)?rows.find(w=>w.tenant_id===tenant&&w.member_role==='owner'&&w.country_code==='SI'):null;
}
function launchEnabled(){return process.env.LNK_STRIPE_LIVE_LAUNCH_COUPON==='LNK50'}
function trialEligible(w){return ['trial','expired'].includes(w?.trial_status)}
function launchEligible(w,interval){return launchEnabled()&&interval==='month'&&trialEligible(w)}
function trialCheckoutParams(w){return trialEligible(w)?{'subscription_data[trial_period_days]':'14',payment_method_collection:'always','subscription_data[trial_settings][end_behavior][missing_payment_method]':'cancel'}:{payment_method_collection:'always'}}
function validLaunchCoupon(c,product){return c?.id==='LNK50'&&c.livemode===true&&c.valid===true&&c.duration==='once'&&c.percent_off===50&&c.metadata?.app==='lnk_business'&&c.metadata?.interval==='month'&&Array.isArray(c.applies_to?.products)&&c.applies_to.products.length===3&&c.applies_to.products.includes(product)}
function choice(plan,interval){return Object.hasOwn(PRICE,plan)&&Object.hasOwn(PRICE[plan],interval)?PRICE[plan][interval]:null}
function validPrice(p,plan,interval){const x=choice(plan,interval);return !!x&&p.id===x[0]&&p.livemode===true&&p.active===true&&p.currency==='eur'&&p.unit_amount===x[1]&&p.tax_behavior==='inclusive'&&p.recurring?.interval===interval&&p.recurring?.interval_count===1}
function planForPrice(p){for(const [plan,intervals] of Object.entries(PRICE))for(const [interval,x] of Object.entries(intervals))if(p===x[0])return {plan,interval};return null;}
function sessionURL(s,c){if(s.livemode!==true||s.customer!==c||s.mode!=='subscription'||s.status!=='open'||!id(s.id,'cs_live_'))return null;try{const u=new URL(s.url);return u.protocol==='https:'&&u.hostname==='checkout.stripe.com'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}}
module.exports={ORIGIN,PRICE,uuid,id,config,pilotUser,StripeClient,user,rpc,verifyWebhook,choice,validPrice,planForPrice,sessionURL,checkoutTrial,trialEligible,trialCheckoutParams,launchEnabled,launchEligible,validLaunchCoupon};
