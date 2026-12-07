// HR eRačun readiness preflight. Simulation only; not a fiscalization or EN16931 validator.
export function checkOib(value){if(typeof value!=="string"||!/^\d{11}$/.test(value))return false;let a=10;for(const ch of value.slice(0,10)){a=(a+Number(ch))%10;if(a===0)a=10;a=(a*2)%11;}return (11-a)%10===Number(value[10]);}
export function normalizeKpd(value){if(typeof value!=="string")return null;return /^(?:\d{6}|\d{2}\.\d{2}\.\d{2})$/.test(value)?value.replaceAll(".",""):null;}
export function preflightHrDraft(draft,catalog){
 const problems=[];if(!draft||typeof draft!=="object")return {ready:false,problems:["DRAFT_REQUIRED"],transmission:"blocked"};
 if(draft.country!=="HR")problems.push("HR_ONLY");
 if(!checkOib(draft.sellerOib))problems.push("SELLER_OIB_INVALID");
 if(!checkOib(draft.buyerOib))problems.push("BUYER_OIB_INVALID");
 if(draft.sellerOib===draft.buyerOib)problems.push("SAME_PARTIES");
 if(typeof draft.issueDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(draft.issueDate)||!Number.isFinite(Date.parse(draft.issueDate))||new Date(draft.issueDate).toISOString().slice(0,10)!==draft.issueDate)problems.push("ISSUE_DATE_INVALID");
 if(!catalog||catalog.verified!==true||!Array.isArray(catalog.codes)||typeof catalog.effectiveFrom!=="string"||typeof catalog.effectiveUntil!=="string"||draft.issueDate<catalog.effectiveFrom||draft.issueDate>catalog.effectiveUntil)problems.push("VERIFIED_EFFECTIVE_KPD_CATALOG_REQUIRED");
 const codes=new Set(catalog?.verified===true&&Array.isArray(catalog.codes)?catalog.codes:[]);
 if(!Array.isArray(draft.items)||draft.items.length===0)problems.push("ITEMS_REQUIRED");
 else for(const [i,row] of draft.items.entries()){
  const n=i+1,code=normalizeKpd(row?.kpd);
  if(!code||!codes.has(code))problems.push("KPD_INVALID_"+n);
  if(typeof row?.description!=="string"||!row.description.trim())problems.push("DESCRIPTION_REQUIRED_"+n);
  if(!Number.isSafeInteger(row?.netCents)||row.netCents<0)problems.push("NET_AMOUNT_INVALID_"+n);
  if(!Number.isSafeInteger(row?.taxCents)||row.taxCents<0)problems.push("TAX_AMOUNT_INVALID_"+n);
 }
 return {ready:problems.length===0,problems,transmission:"blocked",issued:false,notice:"Draft preflight only. Official syntax validation, provider and fiscalization not connected."};
}
