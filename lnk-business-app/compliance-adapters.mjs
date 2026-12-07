// Sandbox-only adapter contract. No network calls, credentials or real issuance.
export function validateDraft(d) {
 const errors=[];
 if(!d || typeof d !== 'object') return ['Draft required'];
 if(!['HR','SI'].includes(d.country)) errors.push('Unsupported country');
 if(typeof d.reference!=='string'||!d.reference.trim()) errors.push('Reference required');
 for(const k of ['sellerTaxId','buyerTaxId']) {
  const pattern=d.country==='HR'?/^(HR)?[0-9]{11}$/:/^(SI)?[0-9]{8}$/;
  if(typeof d[k]!=='string'||!pattern.test(d[k])) errors.push(k+' format invalid');
 }
 if(!Array.isArray(d.items)||!d.items.length||d.items.length>80) errors.push('1–80 items required');
 else for(const i of d.items) if(!i||typeof i.description!=='string'||!i.description.trim()||!Number.isSafeInteger(i.netCents)||i.netCents<0||!Number.isSafeInteger(i.taxCents)||i.taxCents<0) errors.push('Invalid line item');
 return errors;
}
export function simulateSubmission(d) {
 const errors=validateDraft(d);
 return {mode:'simulation',status:errors.length?'validation_failed':'mock_validated',errors,issued:false,fiscalized:false,providerReceipt:null};
}
export function simulateBankMatch(invoice, transactions) {
 if(!invoice||!Number.isSafeInteger(invoice.totalCents)||invoice.totalCents<=0||typeof invoice.reference!=='string'||!invoice.reference.trim()) return [];
 return transactions.filter(t=>t&&t.currency==='EUR'&&t.amountCents===invoice.totalCents&&t.reference===invoice.reference).map(t=>({transactionId:t.id,status:'candidate_only'}));
}
export function submitLive(){throw new Error('Production disabled: provider onboarding, schema validation and end-to-end approval required')}
