import assert from "node:assert/strict";import {checkOib,normalizeKpd,preflightHrDraft} from "./hr-eracun-preflight.mjs";
function fixtureOib(prefix){for(let i=0;i<10;i++)if(checkOib(prefix+i))return prefix+i;throw Error("bad fixture");}
const a=fixtureOib("1234567890"),b=fixtureOib("9876543210");
assert.equal(checkOib(a),true);assert.equal(checkOib(a.slice(0,10)+(Number(a[10])+1)%10),false);
assert.equal(checkOib("123"),false);assert.equal(normalizeKpd("12.34.56"),"123456");assert.equal(normalizeKpd("12-34-56"),null);
const catalog={verified:true,effectiveFrom:"2027-01-01",effectiveUntil:"2027-12-31",codes:["123456"]}; // synthetic QA catalog, not real KPD data
const d={country:"HR",sellerOib:a,buyerOib:b,issueDate:"2027-01-01",items:[{description:"QA only",kpd:"12.34.56",netCents:10000,taxCents:2500}]};
assert.equal(preflightHrDraft(d,catalog).ready,true);assert.equal(preflightHrDraft(d,catalog).transmission,"blocked");assert.equal(preflightHrDraft(d,catalog).issued,false);
assert.ok(preflightHrDraft({...d,issueDate:"2026-12-31"},catalog).problems.includes("VERIFIED_EFFECTIVE_KPD_CATALOG_REQUIRED"));
assert.ok(preflightHrDraft({...d,issueDate:"2027-02-31"},catalog).problems.includes("ISSUE_DATE_INVALID"));
assert.ok(preflightHrDraft(d,null).problems.includes("VERIFIED_EFFECTIVE_KPD_CATALOG_REQUIRED"));
assert.ok(preflightHrDraft({...d,items:[{...d.items[0],kpd:"999999"}]},catalog).problems.includes("KPD_INVALID_1"));
assert.equal(preflightHrDraft({...d,sellerOib:b},catalog).ready,false);
console.log("13 HR draft preflight checks passed");
