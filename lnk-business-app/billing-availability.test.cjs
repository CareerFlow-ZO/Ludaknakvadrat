'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{evaluate}=require('./billing-availability.js');
const si={member_role:'owner',country_code:'SI',trial_status:'trial'};
const live={billing:true,promo:true,portal:true};
test('SI checkout promotion only when explicit readiness and eligible trial',()=>{a.deepEqual(evaluate(si,live,[]),{checkout:true,trial:true,promo:true,portal:false,notice:''});});
test('HR never displays online checkout or card trial before activation',()=>{const r=evaluate({...si,country_code:'HR'},live,[]);a.equal(r.checkout,false);a.equal(r.trial,false);a.equal(r.promo,false);a.match(r.notice,/hrvatske/);});
test('other countries never inherit HR or SI purchase availability',()=>{const r=evaluate({...si,country_code:'AT'},live,[]);a.equal(r.checkout,false);a.equal(r.trial,false);a.match(r.notice,/državo/);});
test('readiness missing or disabled fails closed',()=>{for(const r of [undefined,{}, {billing:false},{billing:'true'}])a.equal(evaluate(si,r,[]).checkout,false);});
test('non-owner never sees purchase or portal controls',()=>{for(const role of ['admin','accountant','member','client','viewer']){const r=evaluate({...si,member_role:role},live,[{subscription_status:'active'}]);a.equal(r.checkout,false);a.equal(r.portal,false);}});
test('existing subscriptions show management not duplicate purchase',()=>{const r=evaluate(si,live,[{subscription_status:'active'}]);a.equal(r.checkout,false);a.equal(r.portal,true);a.equal(r.trial,false);});
test('ineligible trial does not advertise discount',()=>{const r=evaluate({...si,trial_status:'not_eligible'},live,[]);a.equal(r.checkout,true);a.equal(r.trial,false);a.equal(r.promo,false);});

test('missing subscription records fail closed',()=>{for(const rows of [null,undefined,{}])a.equal(evaluate(si,live,rows).checkout,false);});
