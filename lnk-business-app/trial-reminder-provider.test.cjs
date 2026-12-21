const test=require('node:test');
const assert=require('node:assert/strict');
const reminder=require('./trial-reminder.cjs');
const H=require('./stripe-live-server.cjs');
const names=['VERCEL_ENV','LNK_LIVE_TRIAL_REMINDER_ENABLED','LNK_LIVE_TRIAL_REMINDER_PROVIDER','LNK_LIVE_RESEND_KEY','LNK_LIVE_RESEND_FROM','LNK_STRIPE_LIVE_ENABLED','LNK_STRIPE_LIVE_WEBHOOK_ENABLED','LNK_WORKSPACE_LIVE_ENABLED','LNK_STRIPE_LIVE_PORTAL_CONFIG','LNK_STRIPE_LIVE_KEY','LNK_LIVE_BILLING_BRIDGE_KEY','LNK_STRIPE_LIVE_WEBHOOK_SECRET'];
function env(values,fn){return async()=>{const prior=Object.fromEntries(names.map(k=>[k,process.env[k]]));try{for(const k of names)delete process.env[k];Object.assign(process.env,values);await fn();}finally{for(const k of names){if(prior[k]===undefined)delete process.env[k];else process.env[k]=prior[k]}}}}
const basic={LNK_LIVE_TRIAL_REMINDER_ENABLED:'true',LNK_LIVE_TRIAL_REMINDER_PROVIDER:'stripe'};
const config={...basic,VERCEL_ENV:'production',LNK_STRIPE_LIVE_KEY:'rk_live_testfake',LNK_LIVE_BILLING_BRIDGE_KEY:'a'.repeat(64),LNK_STRIPE_LIVE_WEBHOOK_SECRET:'whsec_fake',LNK_STRIPE_LIVE_WEBHOOK_ENABLED:'true',LNK_WORKSPACE_LIVE_ENABLED:'true',LNK_STRIPE_LIVE_PORTAL_CONFIG:'bpc_fake'};
test('Stripe-managed reminders require deliberate enablement',env(basic,async()=>assert.equal(reminder.configured(),true)));
test('disabled remains fail closed',env({...basic,LNK_LIVE_TRIAL_REMINDER_ENABLED:'false'},async()=>assert.equal(reminder.configured(),false)));
test('misspelled provider cannot unlock billing',env({...basic,LNK_LIVE_TRIAL_REMINDER_PROVIDER:'strip'},async()=>assert.equal(reminder.configured(),false)));
test('legacy Resend default still requires a key',env({LNK_LIVE_TRIAL_REMINDER_ENABLED:'true',LNK_LIVE_RESEND_FROM:'billing@lnkdigital.com'},async()=>assert.equal(reminder.configured(),false)));
test('legacy Resend continues to support a dedicated key',env({LNK_LIVE_TRIAL_REMINDER_ENABLED:'true',LNK_LIVE_RESEND_FROM:'billing@lnkdigital.com',LNK_LIVE_RESEND_KEY:'re_example'},async()=>assert.equal(reminder.configured(),true)));
test('Stripe provider never sends duplicate email or fetches customer',env(basic,async()=>assert.equal(await reminder.remind({mapping:'applied',stripe:{call(){throw Error('must not fetch')}},send(){throw Error('must not send')}}),'stripe_managed')));
test('unknown mapping still does not send',env(basic,async()=>assert.equal(await reminder.remind({mapping:'unmapped'}),'unmapped')));
test('Stripe reminder cannot activate checkout without separate billing flag',env(config,async()=>{assert.equal(H.config(),null);assert.ok(H.config(true))}));
test('explicit billing flag plus all existing gates works without Resend',env({...config,LNK_STRIPE_LIVE_ENABLED:'true'},async()=>assert.ok(H.config())));
test('billing still rejects preview deploy',env({...config,LNK_STRIPE_LIVE_ENABLED:'true',VERCEL_ENV:'preview'},async()=>assert.equal(H.config(),null)));
