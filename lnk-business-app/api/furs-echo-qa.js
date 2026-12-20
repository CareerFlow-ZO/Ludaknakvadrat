'use strict';
const Q=require('../furs-echo.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');
 if(process.env.VERCEL_ENV!=='production'||req.method!=='GET'||!Q.authorized(req.query?.qa,process.env.LNK_FURS_ECHO_QA_TOKEN)) return res.status(404).end();
 const c=Q.credentials();
 if(c.state!=='parsed') return res.status(200).json({certificate:false,echo:false,state:c.state,reason:c.reason});
 const result=await Q.echo(c.secureContext);
 return res.status(200).json({certificate:true,...result});
};
