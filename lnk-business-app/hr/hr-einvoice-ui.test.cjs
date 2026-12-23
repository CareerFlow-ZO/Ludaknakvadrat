const test=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class E{
 constructor(tag){this.tagName=tag;this.children=[];this.textContent='';this.hidden=false;this.disabled=false;this.value='';this.attrs={};this.name='';}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node)}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes)}
 add(x){this.append(x)}
 remove(){this.parent.children=this.parent.children.filter(x=>x!==this)}
 click(){this.clicked=true}
 reportValidity(){return true}
 querySelectorAll(q){const tags=q.split(',').map(s=>s.trim());return this.children.flatMap(n=>[...(tags.includes(n.tagName)?[n]:[]),...n.querySelectorAll(q)])}
}
const flush=()=>new Promise(r=>setImmediate(r));
function fixture(){
 const ids=Object.fromEntries(['hrNav','hrPanel','hrForm','hrSupplier','hrBuyer','hrIssue','hrDue','hrSupply','hrProcess','hrReference','hrIban','hrLines','hrAdd','hrReset','hrXml','hrTotals','hrStatus'].map(x=>[x,new E('div')]));
 for(const n of ['hrAdd','hrReset','hrXml'])ids[n].tagName='button';for(const n of ['hrIssue','hrDue','hrSupply','hrReference','hrIban'])ids[n].tagName='input';
 ids.hrForm.append(...Object.keys(ids).filter(k=>!['hrNav','hrPanel','hrForm'].includes(k)).map(k=>ids[k]));
 let requests=[],wait=null,downloads=[],failure=null;const window={};
 const document={getElementById:x=>ids[x],createElement:t=>{const e=new E(t);if(t==='a')downloads.push(e);return e}};
 const context={window,document,Option:class extends E{constructor(){super('option')}},Intl,Date,JSON,Blob,URL:{createObjectURL:()=> 'blob:qa',revokeObjectURL:()=>{}},setTimeout:()=>{},fetch:async(url,opt)=>{const b=JSON.parse(opt.body);requests.push({url,b,auth:opt.headers.Authorization});if(wait)await wait;if(failure)return {ok:false,json:async()=>({error:failure})};return {ok:true,json:async()=>b.action==='preview'?{draft:{status:'draft',submissionAllowed:false,kpdRelease:'2026',kpdValidation:'catalog_membership',totals:{net:'100.00',vat:'25.00',gross:'125.00'}}}:{status:'draft',submissionAllowed:false,mime:'application/xml',content:'<Invoice/>'}}}};
 const path=__dirname+'/../hr-einvoice-live.js';vm.runInNewContext(fs.readFileSync(path,'utf8'),context);
 function fill(){for(const id of ['hrSupplier','hrBuyer']){const p=ids[id];for(const k of p.querySelectorAll('input'))k.value=({name:'QA',oib:'12345678901',street:'Test 1',postal:'10000',city:'Zagreb'})[k.name];p.querySelectorAll('select')[0].value='yes'}const l=ids.hrLines.children[0];for(const k of l.querySelectorAll('input'))if(k.name==='price')k.value='100';else if(k.name==='kpd')k.value='62.20.20';else if(k.name==='name')k.value='Test';ids.hrReference.value='QA';ids.hrIban.value='HR1234567890123456789';}
 const open=(over={})=>window.LNKHREInvoice.open({tenant:'hr1',country:'HR',draftEnabled:true,role:'owner',legalName:'QA',token:async()=>'qa-token',...over});
 return {ids,window,requests,fill,open,downloads,setWait:v=>wait=v,setFailure:v=>failure=v};
}
test('HR tab only for own-country finance roles and never for SI',()=>{const f=fixture();f.open({country:'SI'});a.equal(f.ids.hrNav.hidden,true);f.open({role:'member'});a.equal(f.ids.hrNav.hidden,true);f.open({role:'accountant'});a.equal(f.ids.hrNav.hidden,false);});
test('preview sends correct HR payload and shows returned totals, XML download stays draft-only',async()=>{const f=fixture();f.open();f.fill();f.ids.hrForm.onsubmit({preventDefault(){}});await flush();a.equal(f.requests[0].url,'/api/hr-einvoice-preview');a.equal(f.requests[0].b.action,'preview');a.equal(f.requests[0].b.document.supplier.country,'HR');a.equal(f.requests[0].b.document.supplier.vatId,'HR12345678901');a.equal(f.requests[0].b.document.lines[0].kpd,'62.20.20');a.match(f.ids.hrTotals.textContent,/125.00/);a.match(f.ids.hrStatus.textContent,/šifre postoje u katalogu/);f.ids.hrXml.onclick();await flush();a.equal(f.downloads[0].download,'NACRT-HR.xml');a.equal(f.downloads[0].clicked,true);});
test('switch tenant discards prior pending response and clears fields',async()=>{const f=fixture();f.open();f.fill();let release;f.setWait(new Promise(r=>release=r));f.ids.hrForm.onsubmit({preventDefault(){}});await flush();f.open({tenant:'hr2',legalName:'Other'});release();await flush();a.equal(f.ids.hrTotals.textContent,'');a.equal(f.ids.hrSupplier.querySelectorAll('input')[0].value,'Other');a.equal(f.ids.hrSupplier.querySelectorAll('input')[1].value,'');a.equal(f.ids.hrBuyer.querySelectorAll('input')[0].value,'');});
test('disabled server displayed accurately and no stale totals remain',async()=>{const f=fixture();f.open();f.fill();f.setFailure('HR nacrt još nije dostupan.');f.ids.hrForm.onsubmit({preventDefault(){}});await flush();a.equal(f.ids.hrStatus.textContent,'HR nacrt još nije dostupan.');a.equal(f.ids.hrTotals.textContent,'');});

test('HR draft remains hidden unless the server explicitly enables it',()=>{const f=fixture();f.open({draftEnabled:undefined});a.equal(f.ids.hrNav.hidden,true);f.open({draftEnabled:false});a.equal(f.ids.hrNav.hidden,true);f.open({draftEnabled:true});a.equal(f.ids.hrNav.hidden,false);f.open({draftEnabled:false});a.equal(f.ids.hrNav.hidden,true);a.equal(f.ids.hrPanel.hidden,true);});
