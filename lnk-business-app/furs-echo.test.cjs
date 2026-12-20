const test=require('node:test');
const assert=require('node:assert/strict');
const Q=require('./furs-echo.cjs');
const now=Date.now();const secret='a'.repeat(64);
test('authorization expires and rejects wrong token',()=>{assert.equal(Q.authorized(secret,(now+60000)+':'+secret,now),true);assert.equal(Q.authorized(secret,(now-1)+':'+secret,now),false);assert.equal(Q.authorized('b'.repeat(64),(now+60000)+':'+secret,now),false);assert.equal(Q.authorized(secret,(now+7200000)+':'+secret,now),false);});
test('missing and malformed credentials fail closed',()=>{assert.equal(Q.credentials({}).state,'not_configured');assert.equal(Q.credentials({LNK_FURS_PROD_P12_BASE64:'Zm9v',LNK_FURS_PROD_P12_PASSWORD:'bad'}).state,'certificate_unusable');});
test('only exact successful echo recognized',()=>{assert.equal(Q.interpret(200,'{"EchoResponse":"furs"}').echo,true);assert.equal(Q.interpret(200,'<html>request_rejected</html>').echo,false);assert.equal(Q.interpret(403,'{"EchoResponse":"furs"}').echo,false);assert.equal(Q.interpret(200,'{"EchoResponse":"wrong"}').echo,false);});
test('invalid CA is refused',()=>assert.throws(()=>Q.validatedCA(Buffer.from('fake'),Buffer.from('fake'))));
test('request-shaped echo is separately reported, not accepted as official confirmation',()=>assert.deepEqual(Q.interpret(200,'{"EchoRequest":"furs"}'),{echo:false,reachable:true,state:'echo_request_returned'}));
