'use strict';
// Read-only handoff preflight. It deliberately does not create links, grant access,
// issue invoices, or treat a matching email address as company ownership.
const ACCOUNTING_ORIGIN='https://tbuhflwqjfwzjxhcjdge.supabase.co';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const bearer=v=>typeof v==='string'&&v.length<8192&&/^Bearer [A-Za-z0-9._-]+$/.test(v);
async function verifyAccountingIdentity(auth,key,request=fetch){
 if(!bearer(auth)||typeof key!=='string'||!key.startsWith('sb_publishable_'))return null;
 const headers={apikey:key,Authorization:auth};
 const r=await request(ACCOUNTING_ORIGIN+'/auth/v1/user',{headers,signal:AbortSignal.timeout(8000)});
 if(!r.ok)return null;
 const u=await r.json(); if(!uuid(u.id)||!u.email_confirmed_at)return null;
 // Select only the caller's company-settings row via RLS, not invoices or bank data.
 const cr=await request(ACCOUNTING_ORIGIN+'/rest/v1/accounting_company_settings?select=user_id&user_id=eq.'+encodeURIComponent(u.id)+'&limit=2',{headers,signal:AbortSignal.timeout(8000)});
 if(!cr.ok)throw Error('Accounting verification unavailable');
 const rows=await cr.json();
 return {id:u.id,companyConfigured:Array.isArray(rows)&&rows.length===1&&rows[0].user_id===u.id};
}
async function preflight({businessAuth,accountingAuth,tenantId},{businessUser,workspaceForOwner,accountingIdentity}){
 if(!uuid(tenantId)||!bearer(businessAuth)||!bearer(accountingAuth))return {status:400,body:{error:'invalid_request'}};
 try {
  const user=await businessUser(businessAuth);
  if(!user||!uuid(user.id)||!user.email_confirmed_at)return {status:401,body:{error:'unauthorized'}};
  const workspace=await workspaceForOwner(businessAuth,tenantId);
  if(!workspace||workspace.tenant_id!==tenantId||workspace.member_role!=='owner'||workspace.country_code!=='SI')return {status:403,body:{error:'workspace_not_authorized'}};
  const identity=await accountingIdentity(accountingAuth);
  if(!identity||!uuid(identity.id))return {status:401,body:{error:'accounting_unauthorized'}};
  if(!identity.companyConfigured)return {status:409,body:{error:'accounting_company_not_configured'}};
  return {status:200,body:{state:'both_accounts_verified',linked:false,invoiceAccess:false}};
 } catch {return {status:503,body:{error:'verification_unavailable'}};}
}
module.exports={preflight,verifyAccountingIdentity};
