const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('./furs-bridge.cjs');
const token='a'.repeat(64);
test('missing or malformed secret prevents network call',async()=>{let x=await B.echoViaBridge({token:'bad',fetchImpl:()=>{throw Error('unexpected')}});assert.equal(x.state,'not_configured')});
test('fixed POST; auth only to expected HTTPS service; no redirect',async()=>{let r=await B.echoViaBridge({token:token+'\n',fetchImpl:async(url,opts)=>{assert.equal(url,'https://furs.lnkbusiness.eu/echo');assert.equal(opts.method,'POST');assert.equal(opts.headers.Authorization,'Bearer '+token);assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);return {status:200,json:async()=>({reachable:true,state:'request_echo_observed'})}}});assert.deepEqual(r,{bridge:true,reachable:true,state:'request_echo_observed',fiscalizationReady:false})});
test('rejects auth and unrecognized payload; issuance remains disabled',async()=>{assert.equal((await B.echoViaBridge({token,fetchImpl:async()=>({status:401})})).state,'bridge_auth_rejected');assert.equal((await B.echoViaBridge({token,fetchImpl:async()=>({status:200,json:async()=>({reachable:true,state:'arbitrary'})})})).reachable,false);assert.equal((await B.echoViaBridge({token,fetchImpl:async()=>({status:200,json:async()=>({reachable:true,state:'verified_echo'})})})).fiscalizationReady,false)})
