'use strict';
window.LNKEInvoice=(()=>{
let ctx=null,gen=0,current=null,busy=false,offset=0,issuer=null;
const $=id=>document.getElementById(id), F=['name','street','city','postal','country','tax','vat'], names=['Naziv','Naslov','Kraj','Poštna številka','Država (ISO)','Davčna številka','ID za DDV (če obstaja)'];
const el=(tag,txt)=>{const a=document.createElement(tag);if(txt)a.textContent=txt;return a;};
function field(label,key,value='',type='text',required=true){const l=el('label',label),i=el('input');i.name=key;i.type=type;i.value=value;i.required=required;i.maxLength=240;l.append(i);return l;}
function party(id,p){const a=$(id);a.replaceChildren();F.forEach((f,i)=>a.append(field(names[i],f,p?.[f]??(f==='country'?'SI':''),'text',f!=='vat')))}
function readParty(id){return Object.fromEntries([...$(id).querySelectorAll('input')].map(i=>[i.name,i.value]));}
function drop(name,options,value){const l=el('label',name),s=el('select');s.name=name;for(const [v,t] of options)s.add(new Option(t,v));s.value=value;l.append(s);return l;}
function line(v={}){const div=el('fieldset');div.className='panel';div.append(el('legend','Postavka'),field('Opis','name',v.name||''),field('Količina (npr. 1.5)','qty',v.qty||'1'),field('Cena brez DDV','price',v.price||''),drop('unit',[['C62','Kos'],['HUR','Ura'],['DAY','Dan'],['KGM','kg'],['LTR','Liter'],['MTR','Meter'],['MTK','m²'],['MTQ','m³'],['MON','Mesec']],v.unit||'C62'),drop('category',[['S','Obdavčeno'],['E','Oproščeno'],['AE','Obrnjena obveznost'],['Z','Ničelna stopnja']],v.category||'S'),drop('rate',[['22','22 %'],['9.5','9,5 %'],['5','5 %'],['0','0 %']],String(Number(v.rate??22))),field('Pravna podlaga / razlog oprostitve','reason',v.reason||'','text',false));const b=el('button','Odstrani postavko');b.type='button';b.className='secondary';b.onclick=()=>{if($('eiLines').children.length>1)div.remove()};div.append(b);$('eiLines').append(div);}
function today(){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana',year:'numeric',month:'2-digit',day:'2-digit'});return parts.format(new Date());}
function reset(row=null){current=row;const d=row?.document;party('eiSupplier',d?.supplier||{name:ctx?.legalName||'',country:'SI'});party('eiBuyer',d?.buyer);$('eiIssue').value=d?.issue||today();$('eiDue').value=d?.due||today();$('eiReference').value=d?.reference||'';$('eiIban').value=d?.iban||'';$('eiLines').replaceChildren();(d?.lines||[{}]).forEach(line);$('eiTotals').textContent=d?'Brez DDV: '+d.totals.net+' € · DDV: '+d.totals.vat+' € · Skupaj: '+d.totals.gross+' €':'';$('eiEditing').textContent=row?'Urejanje osnutka':'Nov osnutek';}
function status(s){$('eiStatus').textContent=s;}
let issuerStatus,issuerSave,issuerApply;
function issuerControls(){if(!issuerStatus)return;issuerStatus.textContent=issuer?'Podatki izdajatelja so shranjeni (vneseni s strani podjetja, ne uradno preverjeni).':'Podatki izdajatelja še niso shranjeni.';
 issuerSave.hidden=!(ctx?.role==='owner'&&ctx?.canWrite);issuerApply.hidden=!(issuer&&ctx?.canWrite);
}
function setBusy(x){busy=x;for(const b of $('eiPanel').querySelectorAll('button'))b.disabled=x;}
async function loadIssuer(c,g){const j=await call('issuer_get',{},c,g);if(g!==gen)return;issuer=j.profile;issuerControls();}
function initIssuer(){
 const panel=el('section');panel.className='panel';panel.append(el('h3','Podatki izdajatelja podjetja'),el('p','Lastnik lahko shrani podatke iz polj izdajatelja in IBAN. Uporaba shranjenih podatkov ne izda računa.'));
 issuerStatus=el('p');issuerSave=el('button','Shrani podatke izdajatelja');issuerApply=el('button','Uporabi shranjene podatke');
 for(const b of [issuerSave,issuerApply]){b.type='button';b.className='secondary';}
 issuerSave.onclick=()=>action(async(c,g)=>{if(c.role!=='owner'||!c.canWrite)return;const j=await call('issuer_save',{profile:{supplier:readParty('eiSupplier'),iban:$('eiIban').value}},c,g);if(g!==gen)return;issuer=j.profile;issuerControls();status('Podatki izdajatelja shranjeni.');});
 issuerApply.onclick=()=>{if(!ctx?.canWrite||!issuer||busy)return;party('eiSupplier',issuer.supplier);$('eiIban').value=issuer.iban;status('Podatki izdajatelja uporabljeni v obrazcu.');};
 panel.append(issuerStatus,issuerSave,issuerApply);$('eiPanel').append(panel);issuerControls();
}
async function call(action,args,c,g){const token=await c.token();if(!token||g!==gen)throw Error('Prijava je obvezna.');const r=await fetch('/api/einvoice-drafts-live',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tenant:c.tenant,action,...args})});const j=await r.json();if(!r.ok)throw Error(j.error||'Napaka.');return j;}
async function action(fn){if(!ctx||busy)return;const c=ctx,g=gen;setBusy(true);try{await fn(c,g)}catch(e){if(gen===g)status(e.message||'Napaka.')}finally{if(gen===g)setBusy(false)}}
function addHistory(card,row){
 const toggle=el('button','Zgodovina sprememb');toggle.type='button';toggle.className='secondary';
 const details=el('section');details.hidden=true;details.setAttribute('aria-label','Zgodovina sprememb osnutka');toggle.setAttribute('aria-expanded','false');
 const heading=el('h4','Zgodovina sprememb'),entries=el('div'),more=el('button','Starejše spremembe');more.type='button';more.className='secondary';more.hidden=true;
 details.append(heading,entries,more);let before=null;
 function loadHistory(reset){action(async(c,g)=>{
  const j=await call('history',{id:row.id,before:reset?null:before},c,g);if(g!==gen)return;
  if(reset)entries.replaceChildren();
  for(const item of j.history){const label=({created:'Ustvarjen',updated:'Spremenjen',baseline:'Začetni zapis'})[item.action]||'Zabeležen';const dt=new Date(item.recorded_at);
   const p=el('p','Različica '+item.revision+' · '+label+' · '+dt.toLocaleString('sl-SI',{timeZone:'Europe/Ljubljana'}));
   const hash=el('small','SHA-256: '+item.document_sha256);hash.style.overflowWrap='anywhere';p.append(el('br'),hash);entries.append(p);
  }
  if(reset&&!j.history.length)entries.append(el('p','Ni zabeleženih sprememb.'));
  before=j.nextBefore;more.hidden=before===null;details.hidden=false;toggle.setAttribute('aria-expanded','true');
 });}
 toggle.onclick=()=>{if(!details.hidden){details.hidden=true;toggle.setAttribute('aria-expanded','false');}else loadHistory(true);};
 more.onclick=()=>loadHistory(false);card.append(toggle,details);
}
async function refresh(c,g){const j=await call('list',{offset},c,g);if(g!==gen)return;const list=$('eiDrafts');list.replaceChildren();for(const r of j.drafts){const a=el('div');a.className='panel';a.append(el('strong',r.document.buyer.name),el('p',r.document.issue+' · '+r.document.totals.gross+' EUR · osnutek'));for(const [label,format] of [['Odpri',null],['XML predogled','xml'],['CSV za evidenco','csv'],['JSON za računovodstvo (osnutek)','json']]){const b=el('button',label);b.type='button';b.className='secondary';b.onclick=()=>{if(!format){reset(r);status('');return;}action(async(c,g)=>{const j=await call('export',{id:r.id,format},c,g);if(g!==gen)return;const url=URL.createObjectURL(new Blob([j.content],{type:j.mime})),a=el('a');a.href=url;a.download=j.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});};a.append(b);}addHistory(a,r);list.append(a);}if(!j.drafts.length)list.append(el('p','Ni osnutkov na tej strani.'));$('eiPage').textContent='Stran '+(offset/100+1);$('eiNext').hidden=j.drafts.length<100;$('eiPrev').hidden=offset===0;}
function close(){gen++;ctx=null;current=null;offset=0;issuer=null;issuerControls();setBusy(false);$('eiDrafts').replaceChildren();reset();status('');$('eiNav').hidden=true;$('eiPanel').hidden=true;}
function open(c){if(!['owner','admin','accountant'].includes(c.role)){close();return;}if(ctx?.tenant===c.tenant&&ctx.role===c.role&&ctx.canWrite===c.canWrite){ctx=c;return;}close();ctx=c;$('eiNav').hidden=false;$('eiForm').hidden=!c.canWrite;reset();issuerControls();action(async(c,g)=>{await refresh(c,g);if(g===gen)await loadIssuer(c,g);});}
function init(){initIssuer();const f=$('eiForm');f.onsubmit=e=>{e.preventDefault();action(async(c,g)=>{const doc={supplier:readParty('eiSupplier'),buyer:readParty('eiBuyer'),issue:$('eiIssue').value,due:$('eiDue').value,reference:$('eiReference').value,iban:$('eiIban').value,lines:[...$('eiLines').children].map(a=>Object.fromEntries([...a.querySelectorAll('input,select')].map(i=>[i.name,i.value])))};const j=await call('save',{id:current?.id??null,revision:current?.revision??null,document:doc},c,g);if(g!==gen)return;reset(j.draft);status('Osnutek shranjen. Ni izdani račun.');offset=0;await refresh(c,g);});};$('eiAdd').onclick=()=>{if($('eiLines').children.length<100)line()};$('eiNew').onclick=()=>{reset();status('')};$('eiRefresh').onclick=()=>action(refresh);$('eiNext').onclick=()=>action(async(c,g)=>{offset+=100;await refresh(c,g)});$('eiPrev').onclick=()=>action(async(c,g)=>{offset=Math.max(0,offset-100);await refresh(c,g)});}
init();close();return {open,close};})();
