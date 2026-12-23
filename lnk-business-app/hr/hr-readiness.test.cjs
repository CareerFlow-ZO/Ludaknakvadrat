const test=require('node:test'),a=require('node:assert/strict'),api=require('../api/live-readiness.js');
async function run(environment,workspace,flag){
 for(const [key,value] of Object.entries({VERCEL_ENV:environment,LNK_WORKSPACE_LIVE_ENABLED:workspace,LNK_HR_DRAFT_PREVIEW_ENABLED:flag})){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 const r={setHeader(k,v){this[k]=v;},status(n){this.code=n;return this},json(body){this.body=body;return this}};
 await api({headers:{}},r);return r;
}
test('HR readiness fails closed without explicitly enabled production workspace and draft flag',async()=>{
 for(const [e,w,f,expected,code] of [['preview','true','true',false,503],['production','false','true',false,503],['production','true',undefined,false,200],['production','true','false',false,200],['production','true','true',true,200]]){
 const r=await run(e,w,f);a.equal(r.code,code);a.equal(r.body.hrDraftPreview,expected);a.equal(r['Cache-Control'],'no-store');
 }
});
