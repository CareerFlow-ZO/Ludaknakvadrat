// Server-only transactional trial reminder; never sends marketing. A scheduled Stripe event
// arrives three days before trial end. Restrict retries to the Resend idempotency window.
const ORIGIN='https://app.lnkbusiness.eu';
function provider(){return process.env.LNK_LIVE_TRIAL_REMINDER_PROVIDER||'resend'}
function configured(){
 if(process.env.LNK_LIVE_TRIAL_REMINDER_ENABLED!=='true')return false;
 if(provider()==='stripe')return true; // Stripe Dashboard trial reminders and customer portal verified separately.
 if(provider()!=='resend')return false;
 return /^re_[A-Za-z0-9_]+$/.test(process.env.LNK_LIVE_RESEND_KEY||'')&&/^[^\r\n<>@ ]+@(?:[a-z0-9-]+\.)*lnkdigital\.com$/i.test(process.env.LNK_LIVE_RESEND_FROM||'')}
async function remind({stripe,subscription,event,plan,mapping,now=Math.floor(Date.now()/1000),send=fetch}){
 if(!['applied','duplicate','stale'].includes(mapping))return 'unmapped';
 // Stripe-managed mode never sends a duplicate Resend email or requires its API key.
 if(configured()&&provider()==='stripe')return 'stripe_managed';
 const s=subscription,original=event.data?.object;
 if(s.status!=='trialing'||s.cancel_at_period_end===true||s.cancel_at!=null||!Number.isSafeInteger(s.trial_end)||s.trial_end!==original?.trial_end||s.trial_end<=now)return 'not_due';
 if(!Number.isSafeInteger(event.created)||now-event.created>23*3600||now-event.created< -300||s.trial_end-event.created<2*86400||s.trial_end-event.created>4*86400)throw Error('Trial reminder outside safe delivery window');
 if(!configured())throw Error('Trial reminder not configured');
 const c=await stripe.call('customers/'+s.customer);
 if(c.deleted||c.id!==s.customer||c.metadata?.app!=='lnk_business'||c.metadata?.tenant_id!==s.metadata?.tenant_id||typeof c.email!=='string'||!/^\S+@\S+\.\S+$/.test(c.email)||/[\r\n]/.test(c.email))throw Error('Trial recipient not verified');
 const date=new Intl.DateTimeFormat('sl-SI',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Ljubljana'}).format(new Date(s.trial_end*1000));
 const text='Pozdravljeni,\n\nvaš brezplačni preizkus LNK BUSINESS ('+plan.plan.toUpperCase()+') se zaključi '+date+' (slovenski čas). Po izteku se zaračuna izbrana naročnina v skladu s pogoji, ki ste jih potrdili v Stripe. Za preprečitev samodejnega plačila prekličite naročnino pred tem datumom.\n\nUpravljanje naročnine in preklic: '+ORIGIN+'/onboarding-live.html\n\nLNK BUSINESS';
 const r=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.LNK_LIVE_RESEND_KEY,'Content-Type':'application/json','Idempotency-Key':'lnk-trial-end/'+s.id+'/'+s.trial_end},body:JSON.stringify({from:'LNK BUSINESS <'+process.env.LNK_LIVE_RESEND_FROM+'>',to:[c.email],reply_to:'support@lnkdigital.com',subject:'LNK BUSINESS – preizkus se izteče čez 3 dni',text}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Trial reminder email rejected');
 const result=await r.json();if(!result.id)throw Error('Trial reminder response invalid');return 'accepted';
}
module.exports={configured,remind};