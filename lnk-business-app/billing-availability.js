'use strict';
// Client-side display only. Server checkout must independently enforce country and identity.
(function(root,factory){
 const policy=factory();
 if(typeof module==='object'&&module.exports)module.exports=policy;
 else root.LNKBillingAvailability=policy;
})(typeof window==='undefined'?globalThis:window,()=>{
 function evaluate(workspace,readiness,rows){
  const owner=workspace?.member_role==='owner';
  const country=workspace?.country_code;
  const known=Array.isArray(rows);
  const existing=known&&rows.some(x=>x?.subscription_status!=='none');
  const checkout=owner&&country==='SI'&&readiness?.billing===true&&known&&!existing;
  const trial=checkout&&['trial','expired'].includes(workspace?.trial_status);
  let notice='';
  if(owner&&!existing){
   if(country==='HR')notice='Online kupnja za hrvatske tvrtke još nije aktivirana. Neće vam biti naplaćeno.';
   else if(country!=='SI')notice='Spletni nakup za to državo še ni na voljo.';
   else if(!known)notice='Status naročnine trenutno ni mogoče preveriti.';
   else if(readiness?.billing!==true)notice='Spletno plačilo še ni aktivirano.';
  }
  return {checkout,trial,promo:trial&&readiness?.promo===true,portal:owner&&existing&&readiness?.portal===true,notice};
 }
 return Object.freeze({evaluate});
});
