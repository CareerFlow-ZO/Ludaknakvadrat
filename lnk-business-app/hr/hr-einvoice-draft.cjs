'use strict';
// Croatia domestic B2B draft subset; not an issued/fiscalized eRačun.
// Official references: NN 1/2009 art.3 (OIB); Porezna specification 12.03.2026
// HR-TB-2, BT-158/HR-BR-25; Porezna KPD 2025 notice (changes 01.01.2027).
const {createHash}=require('node:crypto');
const catalog=require('./kpd-2025-codes.json');
const codes2026=new Set(catalog.base);
const codes2027=new Set(catalog.base);
for(const c of catalog.removed)codes2027.delete(c);
for(const c of catalog.added)codes2027.add(c);
const fail=s=>{throw Error(s)};
function str(v,label,max=160,required=true){if(v==null&&!required)return '';if(typeof v!=='string')fail(label+' nije ispravno.');v=v.trim();if((required&&!v)||v.length>max||/[\x00-\x1f\x7f\ufffe\uffff\ud800-\udfff]/u.test(v))fail(label+' nije ispravno.');return v}
function oib(v){v=str(v,'OIB',11);if(!/^\d{11}$/.test(v))fail('OIB mora imati 11 znamenki.');let a=10;for(const c of v.slice(0,10)){a=(a+Number(c))%10;if(a===0)a=10;a=(2*a)%11;}if((11-a)%10!==Number(v[10]))fail('OIB: neispravna kontrolna znamenka.');return v}
function iban(v){v=str(v,'IBAN',21).replace(/ /g,'').toUpperCase();if(!/^HR\d{19}$/.test(v))fail('Očekuje se hrvatski IBAN.');let n=0;for(const c of v.slice(4)+v.slice(0,4)){for(const d of /[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c)n=(n*10+Number(d))%97;}if(n!==1)fail('Neispravna kontrolna znamenka IBAN-a.');return v}
function date(v,label){v=str(v,label,10);if(!/^20\d\d-\d\d-\d\d$/.test(v))fail(label+' nije ispravan.');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail(label+' nije ispravan.');return v}
function party(p,label){if(!p||p.country!=='HR')fail(label+': domaći HR subjekt je obvezan.');const tax=oib(p.oib);if(typeof p.vatRegistered!=='boolean')fail(label+': navedite status PDV-a.');const vat=str(p.vatId,label+' PDV ID',13,false);if((p.vatRegistered&&vat!=='HR'+tax)||(!p.vatRegistered&&vat))fail(label+': nesukladan PDV ID.');const postal=str(p.postal,'Poštanski broj',5);if(!/^\d{5}$/.test(postal))fail('Neispravan poštanski broj.');return {country:'HR',oib:tax,vatRegistered:p.vatRegistered,vatId:vat,name:str(p.name,label+' naziv'),street:str(p.street,label+' adresa'),city:str(p.city,label+' grad'),postal}}
function kpd(v){v=str(v,'KPD 2025',8);if(/^\d{6}$/.test(v))v=v.replace(/^(\d{2})(\d{2})(\d{2})$/,'$1.$2.$3');if(!/^\d{2}\.\d{2}\.\d{2}$/.test(v))fail('KPD mora imati šest znamenki.');return v}
function catalogRelease(issue){const y=issue.slice(0,4);if(!['2026','2027'].includes(y))fail('KPD katalog za godinu računa nije provjeren.');return y}
function validateKpd(v,release){const code=kpd(v);if(!(release==='2026'?codes2026:codes2027).has(code))fail('KPD '+code+' ne postoji u katalogu za '+release+'.');return code}
function fixed(v,s,max,label,positive=false){v=str(v,label,20);if(!new RegExp('^\\d{1,9}(?:\\.\\d{1,'+s+'})?$').test(v))fail(label+' nije ispravno.');const [a,b='']=v.split('.'),n=BigInt(a)*10n**BigInt(s)+BigInt(b.padEnd(s,'0'));if(n>BigInt(max)*10n**BigInt(s)||(positive&&n===0n))fail(label+' izvan raspona.');return n}
function fmt(n,s=2){const b=10n**BigInt(s);return (n/b)+'.'+(n%b).toString().padStart(s,'0')}
function normalize(d){
 if(!d||typeof d!=='object'||Array.isArray(d))fail('Nacrt nedostaje.');
 const supplier=party(d.supplier,'Izdavatelj'),buyer=party(d.buyer,'Kupac');if(supplier.oib===buyer.oib)fail('Izdavatelj i kupac moraju biti različiti.');
 const issue=date(d.issue,'Datum računa'),due=date(d.due,'Rok plaćanja'),supply=date(d.supply,'Datum isporuke');if(due<issue||supply>issue)fail('Provjerite datume isporuke i plaćanja.');
 const release=catalogRelease(issue);
 if(d.currency!=='EUR')fail('Samo EUR je podržan.');
 const process=str(d.process,'Poslovni proces',3);if(!['P1','P2','P3'].includes(process))fail('Podržani su samo osnovni računi P1–P3.');
 const reference=str(d.reference,'Ugovor ili narudžbenica',80);
 if(!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>100)fail('Dodajte od 1 do 100 stavki.');
 let net=0n;const buckets=new Map();
 const lines=d.lines.map((l,i)=>{if(!l||typeof l!=='object')fail('Neispravna stavka.');
 const name=str(l.name,'Opis '+(i+1),240),code=validateKpd(l.kpd,release),q=fixed(l.qty,3,1000000,'Količina',true),p=fixed(l.price,4,10000000,'Cijena'),rate=fixed(l.rate,2,100,'PDV stopa'),category=str(l.category,'PDV kategorija',2),reason=str(l.reason,'Razlog oslobođenja',240,false),unit=str(l.unit||'C62','Jedinica',3);
 if(!['C62','HUR','DAY','KGM','LTR','MTR','MTK','MTQ','MON'].includes(unit))fail('Jedinica nije podržana.');
 let hrTax;
 if(category==='S'){if(!supplier.vatRegistered||![2500n,1300n,500n].includes(rate)||reason)fail('Neispravna obračunata stopa PDV-a.');hrTax='HR:PDV'+String(rate/100n)}
 else if(['E','AE','Z'].includes(category)){if(rate!==0n)fail('Ova kategorija zahtijeva 0% PDV-a.');if(category!=='Z'&&!reason)fail('Potreban je razlog oslobođenja/prijenosa.');if(category==='Z'&&(!supplier.vatRegistered||reason))fail('Neispravna nulta stopa.');if(category==='AE'&&(!supplier.vatRegistered||!buyer.vatRegistered))fail('Prijenos zahtijeva oba PDV ID-a.');hrTax='HR:'+category}
 else fail('Kategorija nije podržana u HR nacrtu.');
 const amount=(q*p+50000n)/100000n;net+=amount;const key=category+'|'+rate;const b=buckets.get(key)||{category,rate,hrTax,reason,net:0n};if(b.reason!==reason)fail('Uskladite pravnu osnovu u istoj poreznoj kategoriji.');b.net+=amount;buckets.set(key,b);
 return {name,kpd:code,qty:fmt(q,3),price:fmt(p,4),rate:fmt(rate),category,hrTax,reason,unit,net:fmt(amount)};
 });
 if(net<=0n||net>99999999999n)fail('Ukupni iznos izvan raspona.');
 let vat=0n;const taxes=[...buckets.values()].map(b=>{const t=(b.net*b.rate+5000n)/10000n;vat+=t;return {category:b.category,rate:fmt(b.rate),hrTax:b.hrTax,reason:b.reason,net:fmt(b.net),tax:fmt(t)};});
 return {schema:'lnk.hr.einvoice.draft.v1',country:'HR',status:'draft',issuanceAllowed:false,submissionAllowed:false,kpdCatalog:'KPD-2025',kpdRelease:release,kpdValidation:'catalog_membership',currency:'EUR',supplier,buyer,issue,due,supply,process,reference,iban:iban(d.iban),lines,taxes,totals:{net:fmt(net),vat:fmt(vat),gross:fmt(net+vat)}};
}
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]));
const tag=(n,v)=>'<'+n+'>'+esc(v)+'</'+n+'>',money=(n,v)=>'<cbc:'+n+' currencyID="EUR">'+esc(v)+'</cbc:'+n+'>';
function xmlParty(kind,p){return '<cac:'+kind+'><cac:Party><cbc:EndpointID schemeID="9934">'+p.oib+'</cbc:EndpointID><cac:PartyIdentification>'+tag('cbc:ID','9934:'+p.oib)+'</cac:PartyIdentification><cac:PartyName>'+tag('cbc:Name',p.name)+'</cac:PartyName><cac:PostalAddress>'+tag('cbc:StreetName',p.street)+tag('cbc:CityName',p.city)+tag('cbc:PostalZone',p.postal)+'<cac:Country><cbc:IdentificationCode>HR</cbc:IdentificationCode></cac:Country></cac:PostalAddress>'+(p.vatRegistered?'<cac:PartyTaxScheme>'+tag('cbc:CompanyID',p.vatId)+'<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>':'')+'<cac:PartyLegalEntity>'+tag('cbc:RegistrationName',p.name)+'</cac:PartyLegalEntity></cac:Party></cac:'+kind+'>'}
function taxXml(x,n){return '<cac:'+n+'>'+tag('cbc:ID',x.category)+tag('cbc:Name',x.hrTax)+tag('cbc:Percent',x.rate)+(x.reason?tag('cbc:TaxExemptionReason',x.reason):'')+'<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:'+n+'>'}
function toUblPreview(input){const d=normalize(input),id='NACRT-HR-'+createHash('sha256').update(JSON.stringify(d)).digest('hex').slice(0,16);
 return '<?xml version="1.0" encoding="UTF-8"?>\n<!-- DRAFT-HR - NOT ISSUED - DO NOT SUBMIT -->\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">'+tag('cbc:UBLVersionID','2.1')+tag('cbc:ProfileID',d.process)+tag('cbc:ID',id)+tag('cbc:IssueDate',d.issue)+tag('cbc:DueDate',d.due)+tag('cbc:InvoiceTypeCode','380')+tag('cbc:Note','NACRT – NIJE IZDANI RAČUN. Nije za fiskalizaciju ni dostavu.')+tag('cbc:DocumentCurrencyCode','EUR')+tag('cbc:BuyerReference',d.reference)+xmlParty('AccountingSupplierParty',d.supplier)+xmlParty('AccountingCustomerParty',d.buyer)+'<cac:Delivery>'+tag('cbc:ActualDeliveryDate',d.supply)+'</cac:Delivery><cac:PaymentMeans><cbc:PaymentMeansCode>30</cbc:PaymentMeansCode><cac:PayeeFinancialAccount>'+tag('cbc:ID',d.iban)+'</cac:PayeeFinancialAccount></cac:PaymentMeans><cac:TaxTotal>'+money('TaxAmount',d.totals.vat)+d.taxes.map(t=>'<cac:TaxSubtotal>'+money('TaxableAmount',t.net)+money('TaxAmount',t.tax)+taxXml(t,'TaxCategory')+'</cac:TaxSubtotal>').join('')+'</cac:TaxTotal><cac:LegalMonetaryTotal>'+money('LineExtensionAmount',d.totals.net)+money('TaxExclusiveAmount',d.totals.net)+money('TaxInclusiveAmount',d.totals.gross)+money('PayableAmount',d.totals.gross)+'</cac:LegalMonetaryTotal>'+d.lines.map((l,i)=>'<cac:InvoiceLine>'+tag('cbc:ID',i+1)+'<cbc:InvoicedQuantity unitCode="'+l.unit+'">'+l.qty+'</cbc:InvoicedQuantity>'+money('LineExtensionAmount',l.net)+'<cac:Item>'+tag('cbc:Name',l.name)+'<cac:CommodityClassification><cbc:ItemClassificationCode listID="CG">'+l.kpd+'</cbc:ItemClassificationCode></cac:CommodityClassification>'+taxXml(l,'ClassifiedTaxCategory')+'</cac:Item><cac:Price>'+money('PriceAmount',l.price)+'</cac:Price></cac:InvoiceLine>').join('')+'</Invoice>';
}
module.exports={oib,kpd,normalize,toUblPreview};
