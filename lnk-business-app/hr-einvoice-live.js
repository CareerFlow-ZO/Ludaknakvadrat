'use strict';
// Croatia preview UX. Independent of Slovenian e-invoice and FURS flows.
window.LNKHREInvoice=(()=>{
let ctx=null,gen=0,busy=false;
const $=id=>document.getElementById(id);
const el=(tag,txt)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;return a;};
function field(label,key,v='',type='text',required=true,max=160){const l=el('label',label),i=el('input');i.name=key;i.type=type;i.required=required;i.value=v;i.maxLength=max;l.append(i);return l;}
function dropdown(label,key,choices,v){const l=el('label',label),i=el('select');i.name=key;for(const [value,name] of choices)i.add(new Option(name,value));i.value=v;l.append(i);return l;}
function data(node){return Object.fromEntries([...node.querySelectorAll('input,select')].map(i=>[i.name,i.value]));}
function party(id,p={}){const target=$(id);target.replaceChildren();for(const [key,label,max] of [['name','Naziv tvrtke',160],['oib','OIB',11],['street','Adresa',160],['postal','Poštanski broj',5],['city','Grad',160]])target.append(field(label,key,p[key]||'','text',true,max));target.append(dropdown('U sustavu PDV-a','vatRegistered',[['','Odaberite'],['yes','Da'],['no','Ne']],''));
 const select=target.querySelectorAll('select')[0];select.required=true;}
function readParty(id){const x=data($(id));if(!['yes','no'].includes(x.vatRegistered))throw Error('Odaberite status PDV-a za obje tvrtke.');const registered=x.vatRegistered==='yes';return {name:x.name,oib:x.oib,street:x.street,postal:x.postal,city:x.city,country:'HR',vatRegistered:registered,vatId:registered?'HR'+x.oib:''};}
function addLine(){if($('hrLines').children.length>=100)return;const x=el('fieldset');x.className='panel';x.append(el('legend','Stavka'),field('Opis','name','','text',true,240),field('KPD 2025 (6 znamenki)','kpd','','text',true,8),field('Količina','qty','1'),field('Cijena bez PDV-a','price',''),dropdown('Jedinica','unit',[['C62','Komad'],['HUR','Sat'],['DAY','Dan'],['KGM','kg'],['LTR','Litra'],['MTR','Metar'],['MTK','m²'],['MTQ','m³'],['MON','Mjesec']],'C62'),dropdown('Porezna kategorija','category',[['S','Oporezivo'],['E','Oslobođeno'],['AE','Prijenos porezne obveze'],['Z','Nulta stopa']],'S'),dropdown('Stopa PDV-a','rate',[['25','25 %'],['13','13 %'],['5','5 %'],['0','0 %']],'25'),field('Pravna osnova (ako je potrebna)','reason','','text',false,240));
 const [unit,cat,rate]=x.querySelectorAll('select');cat.onchange=()=>{rate.value=cat.value==='S'?'25':'0';clearResult();};const remove=el('button','Ukloni stavku');remove.type='button';remove.className='secondary';remove.onclick=()=>{if($('hrLines').children.length>1){x.remove();clearResult()}};x.append(remove);$('hrLines').append(x);}
function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function clearResult(){$('hrTotals').textContent='';$('hrStatus').textContent='';}
function reset(){party('hrSupplier',{name:ctx?.legalName||''});party('hrBuyer');for(const id of ['hrIssue','hrDue','hrSupply'])$(id).value=today();$('hrReference').value='';$('hrIban').value='';$('hrProcess').value='P3';$('hrLines').replaceChildren();addLine();clearResult();}
function setBusy(x){busy=x;for(const b of $('hrForm').querySelectorAll('button'))b.disabled=x;for(const i of $('hrForm').querySelectorAll('input,select'))i.disabled=x;}
function doc(){return {supplier:readParty('hrSupplier'),buyer:readParty('hrBuyer'),currency:'EUR',issue:$('hrIssue').value,due:$('hrDue').value,supply:$('hrSupply').value,process:$('hrProcess').value,reference:$('hrReference').value,iban:$('hrIban').value,lines:[...$('hrLines').children].map(data)}}
async function request(action){if(!ctx||busy)return;const c=ctx,g=gen;let document;try{document=doc()}catch(e){$('hrStatus').textContent=e.message;return;}clearResult();setBusy(true);try{
 const token=await c.token();if(g!==gen)return;if(!token)throw Error('Prijava je obvezna.');
 const response=await fetch('/api/hr-einvoice-preview',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tenant:c.tenant,action,document})});
 const j=await response.json();if(g!==gen)return;if(!response.ok)throw Error(j.error||'Pregled nije dostupan.');
 if(action==='preview'){if(!j.draft||j.draft.status!=='draft'||j.draft.submissionAllowed!==false||j.draft.kpdValidation!=='catalog_membership')throw Error('Neočekivan odgovor.');const t=j.draft.totals;$('hrTotals').textContent='Osnovica: '+t.net+' € · PDV: '+t.vat+' € · Ukupno: '+t.gross+' €';$('hrStatus').textContent='Nacrt izračunat. KPD '+j.draft.kpdRelease+': šifre postoje u katalogu; odgovarajuću klasifikaciju potvrđuje izdavatelj.';}
 else{if(j.status!=='draft'||j.submissionAllowed!==false||j.mime!=='application/xml'||typeof j.content!=='string')throw Error('Neočekivan odgovor.');const url=URL.createObjectURL(new Blob([j.content],{type:'application/xml'})),a=el('a');a.href=url;a.download='NACRT-HR.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('hrStatus').textContent='XML nacrt preuzet. Nije izdan niti fiskaliziran.';}
 }catch(e){if(gen===g)$('hrStatus').textContent=e.message||'Pregled nije dostupan.';}finally{if(gen===g)setBusy(false);}}
function close(){gen++;ctx=null;setBusy(false);reset();$('hrNav').hidden=true;$('hrPanel').hidden=true;}
function open(c){if(!c||c.draftEnabled!==true||c.country!=='HR'||!['owner','admin','accountant'].includes(c.role)){close();return;}if(ctx?.tenant===c.tenant&&ctx.role===c.role){ctx=c;return;}close();ctx=c;reset();$('hrNav').hidden=false;}
function init(){$('hrForm').onsubmit=e=>{e.preventDefault();request('preview')};$('hrForm').oninput=clearResult;$('hrAdd').onclick=()=>{addLine();clearResult()};$('hrReset').onclick=reset;$('hrXml').onclick=()=>{if($('hrForm').reportValidity())request('xml')}}
init();close();return {open,close};})();
