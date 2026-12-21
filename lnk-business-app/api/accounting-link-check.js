const H=require('../stripe-live-server.cjs');
const {preflight,verifyAccountingIdentity}=require('../accounting-link-check.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 // This route is intentionally fail-closed until a separate reviewed migration
 // and integration deployment are available. It must not be used for production SSO.
 if(process.env.VERCEL_ENV!=='production'||process.env.LNK_ACCOUNTING_LINK_PREFLIGHT_ENABLED!=='true')return res.status(503).json({error:'integration_not_enabled'});
 if(req.method!=='POST')return res.status(405).json({error:'method_not_allowed'});
 if(req.headers.origin!==H.ORIGIN)return res.status(403).json({error:'origin_not_allowed'});
 const result=await preflight({businessAuth:req.headers.authorization,accountingAuth:req.headers['x-accounting-authorization'],tenantId:req.body?.tenantId},{businessUser:H.user,workspaceForOwner:H.checkoutTrial,accountingIdentity:auth=>verifyAccountingIdentity(auth,process.env.LNK_ACCOUNTING_PUBLISHABLE_KEY)});
 return res.status(result.status).json(result.body);
};
