'use strict';
const https = require('node:https');
const tls = require('node:tls');
const crypto = require('node:crypto');

function authorized(token, configured, now = Date.now()) {
  if(typeof token !== 'string' || typeof configured !== 'string') return false;
  const [expires, secret, ...rest] = configured.split(':');
  if(rest.length || !/^\d{13}$/.test(expires) || +expires <= now || +expires > now + 60*60*1000 || !/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(token)) return false;
  return crypto.timingSafeEqual(Buffer.from(token,'hex'),Buffer.from(secret,'hex'));
}
function credentials(env = process.env, ca) {
  if(!env.LNK_FURS_PROD_P12_BASE64 || !env.LNK_FURS_PROD_P12_PASSWORD) return {state:'not_configured'};
  const pfx=Buffer.from(env.LNK_FURS_PROD_P12_BASE64,'base64');
  const passphrase=env.LNK_FURS_PROD_P12_PASSWORD;
  try { const secureContext=tls.createSecureContext({pfx,passphrase,minVersion:'TLSv1.2',...(ca?{ca}: {})}); return {state:'parsed',secureContext}; }
  catch(e) { return {state:'certificate_unusable',reason:e.code==='ERR_OSSL_EVP_UNSUPPORTED'?'unsupported_encryption':'parse_or_password'}; }
  finally {pfx.fill(0);}
}
const ROOT_FINGERPRINT='FAD540811AFAE0DC767CDF6572A088FA3CE8493DD82B3B869A67D10AAB4E8124';
function validatedCA(rootBytes, issuerBytes) {
  const root=new crypto.X509Certificate(rootBytes);
  const issuer=new crypto.X509Certificate(issuerBytes);
  if(root.fingerprint256.replaceAll(':','')!==ROOT_FINGERPRINT || !root.ca || !root.verify(root.publicKey) || !issuer.ca || !issuer.checkIssued(root) || !issuer.verify(root.publicKey)) throw new Error('CA verification failed');
  const now=Date.now();
  for(const cert of [root,issuer]) if(Date.parse(cert.validFrom)>now||Date.parse(cert.validTo)<=now) throw new Error('CA validity failed');
  return [root.toString(),issuer.toString()];
}
async function loadCA(){
  const base='https://www.si-trust.gov.si/assets/si-trust-root/';
  const urls=[base+'korensko-potrdilo/si-trust-root.crt',base+'povezovalni-podrejeni/sigovca-2/sigov-ca2.xcert.crt'];
  const certs=await Promise.all(urls.map(async url=>{
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!response.ok) throw new Error('CA download rejected');
    const reader=response.body.getReader(), chunks=[]; let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32768){await reader.cancel();throw new Error('CA too large');}chunks.push(Buffer.from(value));}
    return Buffer.concat(chunks);
  }));
  return validatedCA(...certs);
}
function interpret(status, body) {
  if(status!==200) return {echo:false,state:'http_rejected',httpStatus:status};
  try {const parsed=JSON.parse(body);if(parsed?.EchoResponse==='furs'&&Object.keys(parsed).length===1) return {echo:true,state:'verified_echo'};if(parsed?.EchoRequest==='furs'&&Object.keys(parsed).length===1)return {echo:false,reachable:true,state:'echo_request_returned'};} catch{}
  return {echo:false,state:'unexpected_response',httpStatus:status};
}
function echo(secureContext) {
  return new Promise(resolve=>{
    let settled=false;let req;
    const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);resolve(result);};
    const timer=setTimeout(()=>{req?.destroy();finish({echo:false,state:'network_timeout'});},10000);
    try {
      const body=JSON.stringify({EchoRequest:'furs'});
      req=https.request({hostname:'blagajne.fu.gov.si',port:9003,path:'/v1/cash_registers/echo',method:'POST',secureContext,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false,headers:{'Content-Type':'application/json; charset=UTF-8','Content-Length':Buffer.byteLength(body),'Accept':'application/json'}},res=>{
        let size=0;const chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>32768){finish({echo:false,state:'response_too_large'});res.destroy();return;}chunks.push(chunk);});
        res.on('end',()=>finish(interpret(res.statusCode,Buffer.concat(chunks).toString('utf8'))));
        res.on('error',()=>finish({echo:false,state:'response_error'}));
      });
      req.on('error',e=>finish({echo:false,state:/CERT|TLS|SSL|VERIFY|SELF_SIGNED/.test(e.code||'')?'tls_rejected':'network_error'}));
      req.end(body);
    } catch {finish({echo:false,state:'request_error'});}
  });
}
module.exports={authorized,credentials,interpret,echo,loadCA,validatedCA};
