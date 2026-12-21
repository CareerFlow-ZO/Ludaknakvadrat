'use strict';
// Offline query construction only, based on Croatian AMS technical spec 09.10.2025.
// Does not resolve public DNS, fetch MPS, or transmit documents.
const {createHash}=require('node:crypto'),{oib}=require('./hr-einvoice-draft.cjs');
function base32(bytes){const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,n=0,out='';for(const b of bytes){n=(n<<8)|b;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(n>>>bits)&31]}}if(bits)out+=alphabet[(n<<(5-bits))&31];return out}
function recipientQuery(value,environment){if(!['demo','prod'].includes(environment))throw Error('Explicit AMS environment required');const canonical='9934:'+oib(value),hash=base32(createHash('sha256').update(canonical).digest());return {participant:'iso6523-actorid-upis::'+canonical,query:hash+'.iso6523-actorid-upis.'+environment+'.ams.porezna-uprava.hr.',type:'NAPTR',environment}}
module.exports={recipientQuery};
