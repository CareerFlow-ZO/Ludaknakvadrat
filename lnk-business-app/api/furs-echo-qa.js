'use strict';
const Q=require('../furs-echo.cjs');
const B=require('../furs-bridge.cjs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');
 if(process.env.VERCEL_ENV!=='production'||req.method!=='GET'||!Q.authorized(req.query?.qa,process.env.LNK_FURS_ECHO_QA_TOKEN)) return res.status(404).end();
 return res.status(200).json(await B.echoViaBridge());
};
