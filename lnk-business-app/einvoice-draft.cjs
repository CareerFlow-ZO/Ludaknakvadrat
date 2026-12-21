'use strict';
// Basic UBL 2.1 draft preview. It is not a validated Peppol/e-SLOG submission or issued invoice.
const EU=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
function fail(s){throw new Error(s)}
function str(v,name,max=160,required=true){
 if(v==null&&!required)return '';
 if(typeof v!=='string')fail(name+' ni veljavno.');
 v=v.trim();if((required&&!v)||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(v))fail(name+' ni veljavno.');return v;
}
function date(v,name){v=str(v,name,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!/^20\d\d/.test(v))fail(name+' ni veljaven.');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail(name+' ni veljaven.');return v}
function decimal(v,scale,max,name,positive=false){v=str(v,name,20);if(!new RegExp('^\\d{1,9}(?:\\.\\d{1,'+scale+'})?$').test(v))fail(name+' ni veljaven.');const [a,b='']=v.split('.');const n=BigInt(a)*10n**BigInt(scale)+BigInt(b.padEnd(scale,'0'));if(n>BigInt(max)*10n**BigInt(scale)||(positive&&n===0n))fail(name+' ni veljaven.');return n}
function fmt(n,scale=2){const p=10n**BigInt(scale);return (n/p)+'.'+(n%p).toString().padStart(scale,'0')}
function party(p,name){if(!p||typeof p!=='object'||Array.isArray(p))fail(name+' manjka.');let country=str(p.country,name+' država',2).toUpperCase();if(!EU.has(country))fail(name+' država ni podprta.');let vat=str(p.vat,name+' ID za DDV',24,false).toUpperCase().replace(/\s/g,'');if(vat&&!/^[A-Z]{2}[A-Z0-9]{2,20}$/.test(vat))fail(name+' ID za DDV ni veljaven.');return {name:str(p.name,name+' naziv'),street:str(p.street,name+' naslov'),city:str(p.city,name+' kraj'),postal:str(p.postal,name+' pošta',20),country,tax:str(p.tax,name+' davčna številka',40),vat};}
function iban(v){v=str(v,'IBAN',42,false).replace(/\s/g,'').toUpperCase();if(!v)return '';if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v))fail('IBAN ni veljaven.');let r=0;for(let c of v.slice(4)+v.slice(0,4)){for(let d of /[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c)r=(r*10+Number(d))%97;}if(r!==1)fail('IBAN ni veljaven.');return v;}
function normalize(d){if(!d||typeof d!=='object'||Array.isArray(d))fail('Dokument manjka.');
 const supplier=party(d.supplier,'Izdajatelj'),buyer=party(d.buyer,'Kupec');if(supplier.country!=='SI')fail('Trenutno so podprti slovenski izdajatelji.');
 const issue=date(d.issue,'Datum'),due=date(d.due,'Rok');if(due<issue)fail('Rok ne sme biti pred datumom.');if(!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>100)fail('Dodajte od 1 do 100 postavk.');
 const groups=new Map();let total=0n;
 const lines=d.lines.map((l,i)=>{if(!l||typeof l!=='object')fail('Postavka ni veljavna.');let name=str(l.name,'Opis '+(i+1),240),q=decimal(l.qty,3,1000000,'Količina',true),p=decimal(l.price,4,10000000,'Cena'),category=str(l.category,'DDV kategorija',2),rate=decimal(l.rate,2,100,'DDV stopnja'),reason=str(l.reason,'Razlog oprostitve',240,false),unit=str(l.unit||'C62','Enota',3);
 if(!['C62','HUR','DAY','KGM','LTR','MTR','MTK','MTQ','MON'].includes(unit))fail('Enota ni podprta.');
 if(category==='S'){if(![2200n,950n,500n].includes(rate)||!supplier.vat)fail('Obdavčena postavka zahteva ID za DDV in podprto stopnjo.');reason='';}
 else if(['E','AE','Z'].includes(category)){if(rate!==0n)fail('Ta kategorija zahteva 0 % DDV.');if(category!=='Z'&&!reason)fail('Vnesite razlog oprostitve ali obrnjene davčne obveznosti.');if(category==='AE'&&(!supplier.vat||!buyer.vat))fail('Obrnjena obveznost zahteva oba ID za DDV.');if(category==='Z')reason='';}
 else fail('DDV kategorija ni podprta.');
 const net=(q*p+50000n)/100000n;total+=net;const key=category+'|'+rate+'|'+reason;const g=groups.get(key)||{category,rate,reason,net:0n};g.net+=net;groups.set(key,g);
 return {name,qty:fmt(q,3),price:fmt(p,4),unit,category,rate:fmt(rate),reason,net:fmt(net)};
 });
 if(total<=0n||total>99999999999n)fail('Znesek ni veljaven.');
 let vat=0n;const taxes=[...groups.values()].map(g=>{const tax=(g.net*g.rate+5000n)/10000n;vat+=tax;return {category:g.category,rate:fmt(g.rate),reason:g.reason,net:fmt(g.net),tax:fmt(tax)}});
 return {version:1,currency:'EUR',supplier,buyer,issue,due,reference:str(d.reference,'Referenca kupca',80,false),iban:iban(d.iban),lines,taxes,totals:{net:fmt(total),vat:fmt(vat),gross:fmt(total+vat)}};
}
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]));
const tag=(n,v)=>'<'+n+'>'+esc(v)+'</'+n+'>', money=(n,v)=>'<cbc:'+n+' currencyID="EUR">'+esc(v)+'</cbc:'+n+'>';
function xmlParty(kind,p){return '<cac:'+kind+'><cac:Party><cac:PartyIdentification>'+tag('cbc:ID',p.tax)+'</cac:PartyIdentification><cac:PartyName>'+tag('cbc:Name',p.name)+'</cac:PartyName><cac:PostalAddress>'+tag('cbc:StreetName',p.street)+tag('cbc:CityName',p.city)+tag('cbc:PostalZone',p.postal)+'<cac:Country>'+tag('cbc:IdentificationCode',p.country)+'</cac:Country></cac:PostalAddress>'+(p.vat?'<cac:PartyTaxScheme>'+tag('cbc:CompanyID',p.vat)+'<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>':'')+'<cac:PartyLegalEntity>'+tag('cbc:RegistrationName',p.name)+'</cac:PartyLegalEntity></cac:Party></cac:'+kind+'>';}
function cat(g,classified=false){const n=classified?'ClassifiedTaxCategory':'TaxCategory';return '<cac:'+n+'>'+tag('cbc:ID',g.category)+tag('cbc:Percent',g.rate)+(!classified&&g.reason?tag('cbc:TaxExemptionReason',g.reason):'')+'<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:'+n+'>'}
function toXml(input,id){const d=normalize(input);if(!/^[0-9a-f-]{36}$/i.test(id))fail('ID ni veljaven.');return '<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">'+tag('cbc:UBLVersionID','2.1')+tag('cbc:ID','DRAFT-'+id)+tag('cbc:IssueDate',d.issue)+tag('cbc:DueDate',d.due)+tag('cbc:InvoiceTypeCode','380')+tag('cbc:Note','OSNUTEK – NI IZDAN RAČUN. Samo predogled XML; ne pošiljajte kot e-račun.')+tag('cbc:DocumentCurrencyCode','EUR')+(d.reference?tag('cbc:BuyerReference',d.reference):'')+xmlParty('AccountingSupplierParty',d.supplier)+xmlParty('AccountingCustomerParty',d.buyer)+(d.iban?'<cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cac:PayeeFinancialAccount>'+tag('cbc:ID',d.iban)+'</cac:PayeeFinancialAccount></cac:PaymentMeans>':'')+'<cac:TaxTotal>'+money('TaxAmount',d.totals.vat)+d.taxes.map(g=>'<cac:TaxSubtotal>'+money('TaxableAmount',g.net)+money('TaxAmount',g.tax)+cat(g)+'</cac:TaxSubtotal>').join('')+'</cac:TaxTotal><cac:LegalMonetaryTotal>'+money('LineExtensionAmount',d.totals.net)+money('TaxExclusiveAmount',d.totals.net)+money('TaxInclusiveAmount',d.totals.gross)+money('PayableAmount',d.totals.gross)+'</cac:LegalMonetaryTotal>'+d.lines.map((l,i)=>'<cac:InvoiceLine>'+tag('cbc:ID',i+1)+'<cbc:InvoicedQuantity unitCode="'+esc(l.unit)+'">'+esc(l.qty)+'</cbc:InvoicedQuantity>'+money('LineExtensionAmount',l.net)+'<cac:Item>'+tag('cbc:Name',l.name)+cat(l,true)+'</cac:Item><cac:Price>'+money('PriceAmount',l.price)+'</cac:Price></cac:InvoiceLine>').join('')+'</Invoice>';}
// Prefix formula-like untrusted strings for spreadsheet safety.
function csvCell(x){const s=String(x??'');return '"'+(/^[\s]*[=+@-]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';}
function toCsv(input,id){const d=normalize(input);return '\ufeff'+[['Status','Draft ID','Date','Due','Supplier','Buyer','Currency','Description','Quantity','Unit','Unit net','VAT category','VAT %','Line net','Document net','Document VAT','Document gross'],...d.lines.map((l,i)=>['DRAFT — NOT ISSUED',id,d.issue,d.due,d.supplier.name,d.buyer.name,'EUR',l.name,l.qty,l.unit,l.price,l.category,l.rate,l.net,i===0?d.totals.net:'',i===0?d.totals.vat:'',i===0?d.totals.gross:''])].map(r=>r.map(csvCell).join(';')).join('\r\n');}
// Draft-only portable accounting package. Hash is integrity, not a signature.
const {createHash}=require('node:crypto');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
function accountingDraft(input,tenant,id,revision){
 if(!uuid(tenant)||!uuid(id)||!Number.isInteger(revision)||revision<1||revision>2147483647)fail('Neveljavna različica.');
 const payload={schema:'lnk.accounting.draft.v1',status:'draft',postingAllowed:false,sourceTenant:tenant,draftId:id,revision,document:normalize(input)};
 return {...payload,sha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex')};
}
function verifyAccountingDraft(input,expectedTenant){
 if(!input||!uuid(expectedTenant)||input.sourceTenant!==expectedTenant||input.status!=='draft'||input.postingAllowed!==false||input.schema!=='lnk.accounting.draft.v1')fail('Neveljaven osnutek za računovodstvo.');
 const expected=accountingDraft(input.document,input.sourceTenant,input.draftId,input.revision);
 if(input.sha256!==expected.sha256||JSON.stringify(input.document)!==JSON.stringify(expected.document))fail('Vsebina osnutka se ne ujema.');
 return {sourceKey:expected.sourceTenant+':'+expected.draftId+':'+expected.revision,document:expected.document,status:'draft',postingAllowed:false};
}
function normalizeIssuer(input){
 if(!input||typeof input!=='object')fail('Podatki izdajatelja manjkajo.');
 const supplier=party(input.supplier,'Izdajatelj');
 if(supplier.country!=='SI'||!/^\d{8}$/.test(supplier.tax)||!/^\d{4}$/.test(supplier.postal)||supplier.vat&&supplier.vat!=='SI'+supplier.tax)fail('Preverite slovensko davčno številko, poštno številko in ID za DDV.');
 return {supplier,iban:iban(input.iban)};
}
module.exports={normalizeIssuer,normalize,toXml,toCsv,accountingDraft,verifyAccountingDraft};
