'use strict';
const ENDPOINT='https://furs.lnkbusiness.eu/echo';
async function echoViaBridge({token=process.env.LNK_FURS_BRIDGE_TOKEN,fetchImpl=fetch}={}){
 const secret=typeof token==='string'?token.trim():'';
 if(!/^[a-f0-9]{64}$/.test(secret))return {bridge:false,reachable:false,state:'not_configured',fiscalizationReady:false};
 try{
  const response=await fetchImpl(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+secret,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(response.status!==200)return {bridge:false,reachable:false,state:response.status===401?'bridge_auth_rejected':'bridge_error',fiscalizationReady:false};
  const data=await response.json();
  if(data?.reachable!==true||!['verified_echo','request_echo_observed'].includes(data.state))return {bridge:true,reachable:false,state:'unexpected_response',fiscalizationReady:false};
  return {bridge:true,reachable:true,state:data.state,fiscalizationReady:false};
 }catch{return {bridge:false,reachable:false,state:'connection_error',fiscalizationReady:false};}
}
module.exports={echoViaBridge,ENDPOINT};
