// Host routing policy for LNK BUSINESS EU, staging only.
// Public app/marketing routes are separate. Admin/API stay denied until server-side authorization exists.
export function routeHost(host,path='/'){
 const h=typeof host==='string'?host.toLowerCase().replace(/\.$/,''):'';
 if(h==='admin.lnkbusiness.eu')return {status:403,route:null,reason:'ADMIN_NOT_ENABLED'};
 if(h==='api.lnkbusiness.eu')return {status:503,route:null,reason:'API_NOT_ENABLED'};
 if(h==='accounting.lnkbusiness.eu')return {status:200,route:'accounting-project',reason:'SEPARATE_PROJECT'};
 if(h==='lnkbusiness.eu')return {status:200,route:path==='/'?'/launch-preview.html':path,reason:'MARKETING'};
 if(h==='app.lnkbusiness.eu')return {status:200,route:path==='/'?'/onboarding-staging.html':path,reason:'STAGING_APP'};
 return {status:404,route:null,reason:'UNKNOWN_HOST'};
}
