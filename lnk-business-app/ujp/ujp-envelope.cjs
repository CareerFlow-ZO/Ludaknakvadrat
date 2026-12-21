'use strict';
// Offline ICL envelope candidate based on UJP Opis-ovojnice-za-e-racune.pdf.
// The official XSD ZIP and provider interoperability test are still required.
// Only builds TEST envelopes. It never submits, signs, issues or pays invoices.
const {createHash}=require('node:crypto'),{gzipSync}=require('node:zlib');
const sha=(algorithm,b)=>createHash(algorithm).update(b).digest('hex');
const ok=(b,m)=>{if(!b)throw Error(m)};
function str(s,max,label){ok(typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f\x7f\ufffe\uffff\ud800-\udfff]/u.test(s),'Invalid '+label);return s}
const esc=s=>s.replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]));
const tag=(name,value)=>'<'+name+'>'+esc(String(value))+'</'+name+'>';
const group=(name,body)=>'<'+name+'>'+body+'</'+name+'>';
function iban(s){ok(typeof s==='string'&&/^SI\d{17}$/.test(s),'Invalid SI IBAN');let mod=0;for(const c of s.slice(4)+s.slice(0,4)){for(const d of /[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c)mod=(mod*10+Number(d))%97;}ok(mod===1,'Invalid IBAN checksum');return s}
function bic(s){ok(typeof s==='string'&&/^[A-Z]{4}SI[A-Z0-9]{5}$/.test(s),'Invalid BIC');return s}
function tax(s){ok(typeof s==='string'&&/^\d{8}$/.test(s),'Invalid tax ID');return s}
function date(s){ok(typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s),'Invalid due date');const d=new Date(s+'T00:00:00Z');ok(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s,'Invalid due date');return s}
function amount(s){ok(typeof s==='string'&&/^(0|[1-9]\d{0,8})\.\d{2}$/.test(s)&&s!=='0.00','Invalid amount');return s}
function party(p){ok(p&&p.country==='SI','Only SI test parties supported');ok(typeof p.postal==='string'&&/^\d{4}$/.test(p.postal),'Invalid postal code');str(p.city,65,'city');return {name:str(p.name,70,'name'),country:'SI',street:str(p.street,70,'street'),cityline:str(p.postal+' '+p.city,70,'city'),tax:tax(p.tax),iban:iban(p.iban),bic:bic(p.bic)}}
function address(p){return tag('name',p.name)+tag('country',p.country)+tag('address',p.street)+tag('address',p.cityline)}
function files(items){ok(Array.isArray(items)&&items.length>=1&&items.length<=10,'Invalid attachment count');let seen=new Set(),total=0;return items.map((f,i)=>{ok(f&&typeof f.name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,49}$/.test(f.name)&&!f.name.includes('..'),'Invalid attachment name');let ext=f.name.split('.').at(-1).toUpperCase();ok(i===0?ext==='XML':ext==='PDF','First XML, optional PDF only');ok(!seen.has(f.name.toLowerCase()),'Duplicate attachment');seen.add(f.name.toLowerCase());ok(Buffer.isBuffer(f.bytes)&&f.bytes.length>0&&f.bytes.length<=2_000_000,'Invalid attachment size');total+=f.bytes.length;ok(total<=5_000_000,'Total size exceeded');return {name:f.name,type:ext,bytes:Buffer.from(f.bytes)}})}
// POSIX ustar, fixed mtime/uid/gid for reproducible bytes, no paths or symlinks.
function archive(entries){const parts=[];for(const f of entries){const h=Buffer.alloc(512);h.write(f.name,0,100,'ascii');const oct=(v,o,n)=>h.write(v.toString(8).padStart(n-1,'0')+'\0',o,n,'ascii');oct(0o644,100,8);oct(0,108,8);oct(0,116,8);oct(f.bytes.length,124,12);oct(0,136,12);h.fill(32,148,156);h.write('0',156);h.write('ustar\0',257);h.write('00',263);const sum=h.reduce((a,b)=>a+b,0);h.write(sum.toString(8).padStart(6,'0')+'\0 ',148,8);parts.push(h,f.bytes,Buffer.alloc((512-f.bytes.length%512)%512));}parts.push(Buffer.alloc(1024));return gzipSync(Buffer.concat(parts),{level:9,mtime:0});}
function buildTestEnvelope({environment,metadata,attachments,registryRecipient,docId,timestamp,remittance,purpose}){
 ok(environment==='test'&&registryRecipient?.environment==='test','Test environment only');
 ok(metadata?.testOnly===true,'Test metadata only');const arr=files(attachments);
 // Metadata is supplied by a trusted future invoice parser, not by an end user.
 // It must be bound to the exact XML that was examined by that parser.
 ok(metadata.xmlSha256===sha('sha256',arr[0].bytes),'Invoice XML changed');
 ok(!/<!DOCTYPE|<!ENTITY/i.test(arr[0].bytes.toString('utf8')),'Unsafe XML');
 const sender=party(metadata.supplier),buyer=party(metadata.buyer);
 ok(registryRecipient.tax===buyer.tax&&registryRecipient.iban===buyer.iban&&registryRecipient.recipientBic==='UJPLSI20ICL'&&registryRecipient.paymentBic===buyer.bic,'Recipient route mismatch');
 ok(sender.bic!=='UJPLSI2DICL','Production sender route forbidden');
 ok(metadata.currency==='EUR','Unsupported currency');
 const gross=amount(metadata.payable),due=date(metadata.due),invoiceId=str(metadata.invoiceId,35,'invoice ID');
 ok(/^TEST-[A-Za-z0-9_-]+$/.test(invoiceId)&&/^TEST-[A-Za-z0-9_-]{1,30}$/.test(docId),'Test identifiers required');
 ok(typeof timestamp==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}$/.test(timestamp),'Invalid timestamp');
 const dt=new Date(timestamp+'Z');ok(Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,-1)===timestamp,'Invalid timestamp');
 ok(typeof purpose==='string'&&/^[A-Z]{4}$/.test(purpose),'Invalid purpose');
 const compressed=archive(arr),digest=sha('sha1',compressed),total=arr.reduce((s,f)=>s+f.bytes.length,0);
 const route=(name,p,agent)=>group(name,address(p)+tag(name+'_identifier',p.tax)+group(name+'_eddress',tag(name+'_agent',agent)+tag(name+'_mailbox',p.iban)));
 const payment=group('payment_data',tag('payment_method','0')+group('creditor',address(sender)+tag('creditor_agent',sender.bic)+tag('creditor_account',sender.iban))+group('debtor',address(buyer)+tag('debtor_agent',buyer.bic)+tag('debtor_account',buyer.iban))+tag('requested_execution_date',due)+tag('amount',gross)+tag('currency','EUR')+group('remittance_information',tag('additional_remittance_information',str(remittance,140,'remittance')))+tag('purpose',purpose));
 const xml='<?xml version="1.0" encoding="UTF-8"?>\n<!-- LNK TEST ONLY - DO NOT SUBMIT -->\n'+group('envelope',route('sender',sender,sender.bic)+route('receiver',buyer,registryRecipient.recipientBic)+group('doc_data',tag('doc_type','0002')+tag('doc_type_ver','01')+tag('doc_id',docId)+tag('external_doc_id',invoiceId)+tag('timestamp',timestamp))+payment+group('attachments',tag('hash',digest)+tag('size',total)+tag('count',arr.length)+arr.map(f=>group('attachment',tag('filename',f.name)+tag('size',f.bytes.length)+tag('type',f.type))).join('')));
 return {testOnly:true,schemaValidated:false,submissionAllowed:false,envelope:{name:docId+'.env',bytes:Buffer.from(xml,'utf8')},attachments:arr,archive:compressed,sha1:digest,sha256:sha('sha256',compressed)};
}
module.exports={buildTestEnvelope};
