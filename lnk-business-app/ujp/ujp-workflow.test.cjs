const test=require('node:test'),assert=require('node:assert/strict');
const {makePacket,advance}=require('./ujp-workflow.cjs');
function fixture(){
 const packet=makePacket({name:'envelope.env',bytes:Buffer.from('<envelope/>')},{name:'invoice.xml',bytes:Buffer.from('<Invoice/>')});
 let row={state:'ready',digest:packet.digest};
 let sent=0,committed=0;
 const options={tenant:'a',invoiceId:'1',packet,enabled:true,authorize:async()=>true,validate:async()=>true,
 store:{get:async()=>({...row}),cas:async(t,i,prior,state,extra)=>{if(row.state!==prior.state)return false;row={...row,state,...extra};return true}},
 transport:{withSession:async fn=>fn('fake-session'),sendInvoice:async()=>{sent++;return {Status:'OK',InvoiceId:'123'}},commitInvoice:async req=>{committed++;assert.equal(req.Body.PacketId,'123');return {Status:'OK'}}}};
 return {options,counts:()=>[sent,committed]};
}
test('disabled by default and requires authorization and validation',async()=>{const {options,counts}=fixture();await assert.rejects(advance({...options,enabled:false}));await assert.rejects(advance({...options,authorize:async()=>false}));await assert.rejects(advance({...options,validate:async()=>false}));assert.deepEqual(counts(),[0,0]);});
test('send, archive provider ID, then commit exactly once',async()=>{const {options,counts}=fixture();assert.equal((await advance(options)).state,'accepted');assert.equal((await advance(options)).state,'submitted');await advance(options);assert.deepEqual(counts(),[1,1]);});
test('ambiguous send is not resubmitted',async()=>{const {options,counts}=fixture();const original=options.transport.sendInvoice;options.transport.sendInvoice=async()=>{await original();throw Error('timeout')};await assert.rejects(advance(options));assert.equal((await advance(options)).state,'sending');assert.deepEqual(counts(),[1,0]);});
test('warning requires manual review; no commit',async()=>{const {options}=fixture();options.transport.sendInvoice=async()=>({Status:'Warning',InvoiceId:'123'});assert.equal((await advance(options)).state,'review');assert.equal((await advance(options)).state,'review');});
test('draft or malformed attachment rejected',()=>{assert.throws(()=>makePacket({name:'e.env',bytes:Buffer.from('<e/>')},{name:'i.xml',bytes:Buffer.from('<ID>DRAFT-123</ID>')}));assert.throws(()=>makePacket({name:'../e.env',bytes:Buffer.from('<e/>')},{name:'i.xml',bytes:Buffer.from('<Invoice/>')}));});
test('changed bytes cannot be submitted',async()=>{const {options,counts}=fixture();options.packet.Body.Envelope.Content='fake';await assert.rejects(advance(options));assert.deepEqual(counts(),[0,0]);});

test('envelope must have ENV extension per UJP specification',()=>{assert.throws(()=>makePacket({name:'e.xml',bytes:Buffer.from('<e/>')},{name:'i.xml',bytes:Buffer.from('<Invoice/>')}));});
test('failed archive update never triggers a second send',async()=>{const {options,counts}=fixture();const cas=options.store.cas;options.store.cas=async(t,i,p,s,e)=>s==='accepted'?false:cas(t,i,p,s,e);await assert.rejects(advance(options),/reconcile/);assert.equal((await advance(options)).state,'sending');assert.deepEqual(counts(),[1,0]);});
