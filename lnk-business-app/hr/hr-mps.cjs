'use strict';
// Croatia MPS 1.3, 08.10.2025, sections 4.1/4.2 and annex 2.
// https://porezna.gov.hr/fiskalizacija/api/dokumenti/141
// AMS DNS records: https://porezna.gov.hr/fiskalizacija/api/dokumenti/142
// This is a DEMO-only metadata retrieval client; no AS4 transmission or XML trust assertion.
const {recipientQuery}=require('./hr-ams.cjs');
const DOCUMENT='urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice##urn:cen.eu:en16931:2017#compliant#urn:mfin.gov.hr:cius-2025:1.0#conformant#urn:mfin.gov.hr:ext-2025:1.0::2.1';
const DOC_SCHEME='busdox-docid-qns';
const MAX_BYTES=256*1024;
function error(code){throw Object.assign(new Error(code),{code})}
function httpsBase(value){
 if(typeof value!=='string'||value.length>2048||/[\s\\%]/.test(value))error('invalid_mps_base');
 let u;try{u=new URL(value)}catch{error('invalid_mps_base')}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname.includes('.')||!/^https:\/\//.test(value))error('invalid_mps_base');
 if(value!==u.href&&value+'/'!==u.href)error('invalid_mps_base');
 return u.href.replace(/\/$/,'');
}
function selectMps(records,allowlist){
 if(!Array.isArray(records)||!Array.isArray(allowlist)||!allowlist.length||records.length>100)error('invalid_mps_configuration');
 const allowed=new Set(allowlist.map(httpsBase));
 const candidates=[];
 for(const record of records){
  if(!record||typeof record.flags!=='string'||typeof record.service!=='string'||record.flags.toUpperCase()!=='U'||record.service.toLowerCase()!=='eracun:meta')continue;
  if(!Number.isInteger(record.order)||record.order<0||record.order>65535||!Number.isInteger(record.preference)||record.preference<0||record.preference>65535||!['','.'].includes(record.replacement)||typeof record.regexp!=='string')error('invalid_naptr');
  // The Croatian profile specifies a fixed result, never execute a DNS-supplied regex.
  const m=/^!\^\.\*\$!([^!]+)!$/.exec(record.regexp);
  if(!m)error('invalid_naptr');
  candidates.push({order:record.order,preference:record.preference,base:httpsBase(m[1])});
 }
 if(!candidates.length)error('recipient_not_found');
 candidates.sort((a,b)=>a.order-b.order||a.preference-b.preference);
 const top=candidates[0];
 if(candidates.some(x=>x.order===top.order&&x.preference===top.preference&&x.base!==top.base))error('ambiguous_mps');
 if(!allowed.has(top.base))error('mps_not_approved');
 return top.base;
}
function metadataRequest(oib,records,allowedBases){
 const recipient=recipientQuery(oib,'demo');
 const base=selectMps(records,allowedBases);
 const doc=DOC_SCHEME+'::'+DOCUMENT;
 // RFC3986: encode each segment, including all hash characters (never URL fragments).
 const segment=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
 const url=base+'/'+segment(recipient.participant)+'/services/'+segment(doc);
 return Object.freeze({url,participant:recipient.participant,document:doc,environment:'demo',method:'GET',submissionAllowed:false});
}
async function readLimited(response){
 if(!response.body||typeof response.body.getReader!=='function')error('mps_body_unavailable');
 const reader=response.body.getReader();const chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES)error('mps_response_too_large');chunks.push(Buffer.from(value))}}
 finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))}catch{error('invalid_mps_encoding')}
}
async function lookupDemo(oib,{environment,resolveNaptr,allowedBases,fetchImpl=globalThis.fetch}={}){
 if(environment!=='demo'||typeof resolveNaptr!=='function'||typeof fetchImpl!=='function'||!Array.isArray(allowedBases)||!allowedBases.length)error('demo_only');
 // Configuration is server-owned; no end-user URL input. No production fallback.
 const recipient=recipientQuery(oib,'demo');
 let records;try{records=await resolveNaptr(recipient.query)}catch(e){if(e?.code==='ENOTFOUND'||e?.code==='ENODATA')error('recipient_not_found');error('ams_unavailable')}
 const plan=metadataRequest(oib,records,allowedBases);
 let response;try{response=await fetchImpl(plan.url,{method:'GET',headers:{Accept:'application/xml, text/xml'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})}catch{error('mps_unavailable')}
 if(response.redirected||response.status>=300&&response.status<400)error('mps_redirect_blocked');
 if(response.status===404)error('recipient_not_found');
 if(response.status!==200)error('mps_unavailable');
 const type=response.headers.get('content-type')||'';
 if(!/^(application|text)\/xml(?:\s*;|$)/i.test(type))error('invalid_mps_content_type');
 const xml=await readLimited(response);
 if(!xml.trim()||/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml))error('invalid_mps_xml');
 // Never return an actionable endpoint. Raw content is not verified; trust-chain and
 // XML-signature validation must be implemented independently before it can be used.
 return {state:'metadata_received_unverified',environment:'demo',participant:plan.participant,document:plan.document,xml,signatureVerified:false,submissionAllowed:false};
}
module.exports={DOCUMENT,DOC_SCHEME,selectMps,metadataRequest,lookupDemo,MAX_BYTES};
