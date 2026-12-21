'use strict';
// UJP B2B GetAllRecipients response mapping (offline, no external traffic).
// Only exact tax + IBAN matches to an explicitly selected registry entry.
// Source: UJPeracun B2B 2.6 section 3.4 and UJP envelope specification.
// A caller must bind the registry response to an authenticated session and
// environment; this validation does not establish a legal identity.
function must(v,msg){if(!v)throw Error(msg)}
function tax(v){must(typeof v==='string','Invalid tax ID');const t=v.trim().toUpperCase().replace(/^SI/,'');must(/^\d{8}$/.test(t),'Invalid Slovenian tax ID');return t}
function iban(v){must(typeof v==='string','Invalid account');v=v.replace(/\s/g,'').toUpperCase();must(/^SI\d{17}$/.test(v),'Invalid Slovenian IBAN');let n=0;for(const c of v.slice(4)+v.slice(0,4)){for(const d of /[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c)n=(n*10+Number(d))%97;}must(n===1,'Invalid IBAN checksum');return v}
function bic(v){must(typeof v==='string','Invalid BIC');v=v.trim().toUpperCase();must(/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v),'Invalid BIC');return v.length===8?v+'XXX':v}
function bounded(v,max,required=true){if(v==null&&!required)return '';must(typeof v==='string','Invalid registry text');v=v.trim();must((!required||v.length>0)&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v),'Invalid registry text');return v}
function resolveRecipient({registry,environment,expectedTax,expectedIban,expectedProrupIdent}){
 must(environment==='test'||environment==='production','Explicit environment required');
 must(registry&&registry.environment===environment&&Array.isArray(registry.Recipients)&&registry.Recipients.length<=100000,'Registry environment unavailable');
 const t=tax(expectedTax),a=iban(expectedIban);
 const matching=registry.Recipients.filter(r=>{try{return tax(r.TaxId)===t&&iban(r.AccountNo)===a}catch{return false}});
 must(matching.length===1,'Recipient missing or ambiguous in registry');
 const r=matching[0],routeBic=bic(r.RecipientBic);
 must(routeBic===(environment==='test'?'UJPLSI20ICL':'UJPLSI2DICL'),'Recipient BIC incompatible with UJP environment');
 const code=bounded(r.ProrupIdent,5);
 must(/^\d{5}$/.test(code),'Invalid public budget recipient code');
 if(expectedProrupIdent!=null)must(code===expectedProrupIdent,'Recipient code mismatch');
 must(r.Country==null||r.Country===''||r.Country==='SI','Invalid recipient country');
 return Object.freeze({tax:t,iban:a,recipientBic:routeBic,paymentBic:bic(r.PaymentBic),name:bounded(r.Name,70),address:bounded(r.Address,70,false),city:bounded(r.City,70,false),country:'SI',prorupIdent:code,registration:bounded(r.IdentNo,10),environment});
}
module.exports={resolveRecipient};
