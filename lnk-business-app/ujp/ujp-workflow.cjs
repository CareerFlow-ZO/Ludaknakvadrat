'use strict';
// UJP B2B 2.6 orchestration only. A WSDL-bound transport, official
// validation, tenant authorization and durable CAS store are required.
// No endpoint, certificate or production credentials are embedded.
const {createHash}=require('node:crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
function check(c,msg){if(!c)throw Error(msg)}
function attachment(item){
 check(item&&Buffer.isBuffer(item.bytes)&&item.bytes.length>0&&item.bytes.length<=2_000_000,'Invalid attachment');
 check(typeof item.name==='string'&&/^[A-Za-z0-9_.-]{1,50}$/.test(item.name)&&!item.name.includes('..'),'Invalid filename');
 return {FileName:item.name,Content:item.bytes.toString('base64')};
}
function makePacket(envelope,invoice){
 const Envelope=attachment(envelope),attachment0=attachment(invoice);
 check(!/LNK TEST ONLY/i.test(envelope.bytes.toString('utf8')),'Test-only envelope cannot be submitted');
 check(Envelope.FileName!==attachment0.FileName&&/\.env$/i.test(Envelope.FileName)&&/\.xml$/i.test(attachment0.FileName),'Invalid invoice packet');
 // Drafts from the existing draft export are deliberately never accepted.
 check(!/DRAFT-|OSNUTEK/i.test(invoice.bytes.toString('utf8')),'Draft cannot be sent');
 const Body={Envelope,Attachments:[attachment0]};
 return {Body,digest:hash(JSON.stringify(Body))};
}
function status(body,allowed){check(body&&allowed.includes(body.Status),'Unrecognized UJP status');return body.Status}
function packetId(id){check(typeof id==='string'&&/^[A-Za-z0-9_-]{1,18}$/.test(id),'Invalid UJP packet ID');return id}
// Transport is a trusted internal adapter; it must map WSDL types and provide
// mTLS, bounded timeouts, disabled XML external entities and redacted logging.
// Store must atomically CAS immutable records by tenant + issued invoice ID.
async function advance({transport,store,authorize,validate,tenant,invoiceId,packet,enabled=false}){
 check(enabled===true,'UJP exchange not enabled');
 check(await authorize(tenant,invoiceId),'Not authorized');
 check(await validate(tenant,invoiceId,packet),'Official validation required');
 check(packet&&hash(JSON.stringify(packet.Body))===packet.digest,'Packet changed');
 const row=await store.get(tenant,invoiceId);
 check(row&&row.digest===packet.digest,'Archive missing or changed');
 if(!['ready','accepted'].includes(row.state))return row;
 await transport.withSession(async session=>{
   check(typeof session==='string'&&session.length>0&&session.length<=50,'Invalid UJP session');
   const header={SessionId:session,SenderId:'',ReceiverId:''};
   if(row.state==='ready'){
     check(await store.cas(tenant,invoiceId,row,'sending',{}),'Concurrent operation');
     // A timeout leaves sending state: reconcile, never blindly resubmit.
     const result=await transport.sendInvoice({Header:header,Body:packet.Body});
     const s=status(result,['OK','Warning','Error']);
     if(s==='Error')check(await store.cas(tenant,invoiceId,{...row,state:'sending'},'rejected',{}),'Archive update failed; reconcile');
     else check(await store.cas(tenant,invoiceId,{...row,state:'sending'},s==='Warning'?'review':'accepted',{providerId:packetId(result.InvoiceId)}),'Archive update failed; reconcile');
   }else{
     check(await store.cas(tenant,invoiceId,row,'committing',{}),'Concurrent operation');
     const result=await transport.commitInvoice({Header:header,Body:{PacketId:packetId(row.providerId)}});
     const s=status(result,['OK','AlreadyCommited','Error']);
     check(await store.cas(tenant,invoiceId,{...row,state:'committing'},s==='Error'?'commit_review':'submitted',{}),'Archive update failed; reconcile');
   }
 });
 return store.get(tenant,invoiceId);
}
module.exports={makePacket,advance};
