const H=require('../stripe-live-server.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Vary','Authorization');
 const workspace=process.env.VERCEL_ENV==='production'&&process.env.LNK_WORKSPACE_LIVE_ENABLED==='true';
 const webhookConfigured=!!H.config(true);
 if(!workspace)return res.status(503).json({workspace:false,billing:false,webhookConfigured,portal:false,ai:false,promo:false,hrDraftPreview:false});
 let billing=!!H.config();
 if(!billing&&H.config(false,true)&&typeof req.headers?.authorization==='string'){
  try{billing=H.pilotUser(await H.user(req.headers.authorization));}catch{billing=false;}
 }
 return res.status(200).json({workspace,billing,webhookConfigured,hrDraftPreview:process.env.LNK_HR_DRAFT_PREVIEW_ENABLED==='true',promo:billing&&H.launchEnabled(),portal:billing&&H.id(process.env.LNK_STRIPE_LIVE_PORTAL_CONFIG,'bpc_'),ai:process.env.LNK_AI_LIVE_ENABLED==='true'&&!!process.env.LNK_AI_LIVE_GATEWAY_KEY});
};