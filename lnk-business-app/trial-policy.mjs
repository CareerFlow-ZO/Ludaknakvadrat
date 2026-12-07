// Trial entitlement policy — use only with trusted server data, never as browser authorization.
export const TRIAL_DAYS=14;
const DAY_MS=86400000;
const paidStatuses=new Set(["active"]);
export function trialWindow(activatedAt){
  if(typeof activatedAt!=="string" || !/^\d{4}-\d{2}-\d{2}T/.test(activatedAt))throw new Error("Invalid server activation timestamp");
  const start=Date.parse(activatedAt);
  if(!Number.isFinite(start))throw new Error("Invalid server activation timestamp");
  return {start:new Date(start).toISOString(),end:new Date(start+TRIAL_DAYS*DAY_MS).toISOString()};
}
export function entitlement({verified=false,member=false,trialStartedAt=null,verifiedSubscriptionStatus=null,serverNowMs}={}){
  if(!Number.isFinite(serverNowMs))throw new Error("Trusted server timestamp required");
  if(!verified || !member)return {status:"denied",canWrite:false,canExport:false,daysRemaining:0};
  if(paidStatuses.has(verifiedSubscriptionStatus))return {status:"paid",canWrite:true,canExport:true,daysRemaining:0};
  if(!trialStartedAt)return {status:"eligible",canWrite:false,canExport:true,daysRemaining:0};
  const {start,end}=trialWindow(trialStartedAt);
  if(serverNowMs<Date.parse(start))return {status:"denied",canWrite:false,canExport:false,daysRemaining:0};
  const remaining=Date.parse(end)-serverNowMs;
  return {status:remaining>0?"trial":"expired",canWrite:remaining>0,canExport:true,daysRemaining:Math.max(0,Math.ceil(remaining/DAY_MS)),expiresAt:end};
}
