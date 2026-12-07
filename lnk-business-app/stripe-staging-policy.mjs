// Server-only staging billing helpers. No Stripe key or live mode accepted.
export const catalog=Object.freeze({start:{month:2499,year:26999},pro:{month:4599,year:49999},gastro:{month:5999,year:64999},accounting_pro:{month:3990},all_in_one:{month:7990}});
const blocked=new Set(["active","trialing","past_due","incomplete","unpaid","paused"]);
export function assertCheckoutEligible({verified=false,role,existingStatus="none",mode}){
 if(mode!=="test"||!verified||role!=="owner"||blocked.has(existingStatus))throw new Error("Checkout unavailable");
}
export function validateTestPrice(price,plan,interval){
 const expected=catalog[plan]?.[interval];
 if(!expected||!price||price.livemode!==false||price.active!==true||price.currency!=="eur"||price.unit_amount!==expected||price.recurring?.interval!==interval||price.recurring?.interval_count!==1||price.tax_behavior!=="exclusive"||!/^price_[A-Za-z0-9]+$/.test(price.id))throw new Error("Invalid configured test price");
 return price.id;
}
export function buildTestCheckout({eligibility,price,plan,interval,customerId,returnOrigin,allowedOrigins,tag}){
 assertCheckoutEligible(eligibility);
 const priceId=validateTestPrice(price,plan,interval);
 if(!/^cus_[A-Za-z0-9]+$/.test(customerId))throw new Error("Unmapped Stripe customer");
 const origin=new URL(returnOrigin).origin;
 if(!origin.startsWith("https://")||!allowedOrigins.includes(origin)||returnOrigin!==origin)throw new Error("Invalid return origin");
 if(!/^[a-z]{8}$/.test(tag))throw new Error("Invalid integration tag");
 // 14-day no-card trial is managed by our database, not a second Stripe trial.
 // No tax configuration is enabled until sandbox tax registrations are validated.
 return {mode:"subscription",customer:customerId,line_items:[{price:priceId,quantity:1}],success_url:origin+"/onboarding-staging.html?checkout=success",cancel_url:origin+"/onboarding-staging.html?checkout=cancel",billing_address_collection:"required",integration_identifier:"lnk-staging-"+tag};
}
