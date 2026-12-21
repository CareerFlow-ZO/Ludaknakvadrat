const test=require('node:test');
const assert=require('node:assert/strict');
const H=require('./stripe-live-server.cjs');
const readiness=require('./api/live-readiness.js');
const checkout=require('./api/stripe-checkout-live.js');
const portal=require('./api/stripe-portal-live.js');
function env(t){
 const vars={VERCEL_ENV:'production',LNK_WORKSPACE_LIVE_ENABLED:'true',LNK_STRIPE_LIVE_WEBHOOK_ENABLED:'true',LNK_STRIPE_LIVE_KEY:'rk_live_dummy',LNK_LIVE_BILLING_BRIDGE_KEY:'a'.repeat(64),LNK_STRIPE_LIVE_WEBHOOK_SECRET:'whsec_dummy',LNK_STRIPE_LIVE_PORTAL_CONFIG:'bpc_dummy',LNK_LIVE_TRIAL_REMINDER_ENABLED:'true',LNK_LIVE_TRIAL_REMINDER_PROVIDER:'stripe',LNK_STRIPE_LIVE_PILOT_ENABLED:'true',LNK_STRIPE_LIVE_PILOT_EMAIL:'owner@example.invalid',LNK_STRIPE_LIVE_ENABLED:'false'};
 for(const [k,v] of Object.entries(vars)){const old=process.env[k];process.env[k]=v;t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old})}
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Network disabled for unit test')});
}
const owner={email:'OWNER@example.invalid',email_confirmed_at:'2026-01-01'},notOwner={email:'other@example.invalid',email_confirmed_at:'2026-01-01'};
const res=()=>({setHeader(){},status(s){this.code=s;return this},json(b){this.body=b;return this}});
test('pilot is independent of public billing gate, requires verified matching identity',t=>{env(t);assert.equal(H.config(),null);assert.ok(H.config(false,true));assert.equal(H.pilotUser(owner),true);assert.equal(H.pilotUser(notOwner),false);assert.equal(H.pilotUser({...owner,email_confirmed_at:null}),false);process.env.LNK_STRIPE_LIVE_PILOT_ENABLED='false';assert.equal(H.config(false,true),null);assert.equal(H.pilotUser(owner),false);});
test('public readiness stays disabled, verified pilot obtains billing and portal',async t=>{env(t);t.mock.method(H,'user',async auth=>auth==='Bearer owner'?owner:notOwner);for(const [auth,expected] of [[undefined,false],['Bearer other',false],['Bearer owner',true]]){const r=res();await readiness({headers:{authorization:auth}},r);assert.equal(r.body.billing,expected);assert.equal(r.body.portal,expected);}});
test('checkout and portal reject nonpilot before RPC or Stripe',async t=>{env(t);t.mock.method(H,'user',async()=>notOwner);const req={headers:{origin:H.ORIGIN,authorization:'Bearer test'},method:'POST',body:{tenant:'11111111-1111-4111-8111-111111111111',plan:'start',interval:'month'}};for(const handler of [checkout,portal]){const r=res();await handler(req,r);assert.equal(r.code,403);}});
test('pilot cannot activate preview',t=>{env(t);process.env.VERCEL_ENV='preview';assert.equal(H.config(false,true),null);});
