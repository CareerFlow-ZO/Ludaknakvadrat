import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@23.2.0";
import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const PRICE_MAP={"price_1UkB9aKpQgXbrb0cTOGPrnlr":{"plan":"start","interval":"year","amount":26999},"price_1UkB9WKpQgXbrb0cNI1UK8CL":{"plan":"gastro","interval":"year","amount":64999},"price_1UkB9TKpQgXbrb0cRcgjOtbT":{"plan":"pro","interval":"year","amount":49999},"price_1UkB9IKpQgXbrb0ceV3oaV4V":{"plan":"gastro","interval":"month","amount":5999},"price_1UkB9EKpQgXbrb0c0LzngVWA":{"plan":"accounting_pro","interval":"month","amount":3990},"price_1UkB9BKpQgXbrb0clziGWUfV":{"plan":"all_in_one","interval":"month","amount":7990},"price_1UkB98KpQgXbrb0cRqHvUcqz":{"plan":"pro","interval":"month","amount":4599},"price_1UkB8wKpQgXbrb0cjTau8qiY":{"plan":"start","interval":"month","amount":2499}} as Record<string,{plan:string,interval:string,amount:number}>;
const reply=(status:number,result:string)=>new Response(JSON.stringify({result}),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const supported=new Set(["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"]);
Deno.serve(async req=>{
 if(req.method!=="POST")return reply(405,"method_not_allowed");
 const key=Deno.env.get("STRIPE_STAGING_KEY")??"",secret=Deno.env.get("STRIPE_STAGING_WEBHOOK_SECRET")??"",url=Deno.env.get("SUPABASE_URL")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(!/^(rk|sk)_test_/.test(key)||!secret.startsWith("whsec_")||url!=="https://hcunktpmkwrdmtksbqfo.supabase.co"||!service)return reply(503,"staging_not_configured");
 const signature=req.headers.get("stripe-signature");if(!signature)return reply(400,"missing_signature");
 const raw=await req.text();if(raw.length>1000000)return reply(413,"payload_too_large");
 const stripe=new Stripe(key,{apiVersion:"2026-11-18.endive" as Stripe.LatestApiVersion,httpClient:Stripe.createFetchHttpClient()});
 let event:Stripe.Event;
 try{event=await stripe.webhooks.constructEventAsync(raw,signature,secret,300,Stripe.createSubtleCryptoProvider());}catch{return reply(400,"invalid_signature")}
 if(event.livemode!==false)return reply(400,"live_event_rejected");
 if(!supported.has(event.type))return reply(200,"ignored_event_type");
 const eventObject=event.data.object as Stripe.Subscription;
 try{
  const account=await stripe.accounts.retrieve();
  if(account.id!=="acct_1UFGZnKpQgXbrb0c")return reply(503,"wrong_stripe_account");
  const sub=await stripe.subscriptions.retrieve(eventObject.id);
  if(sub.livemode!==false||sub.items.data.length!==1)return reply(400,"invalid_subscription");
  const item=sub.items.data[0],price=item.price,mapping=PRICE_MAP[price.id];
  if(!mapping||price.livemode!==false||price.currency!=="eur"||price.unit_amount!==mapping.amount||price.recurring?.interval!==mapping.interval||price.recurring?.interval_count!==1||price.tax_behavior!=="exclusive")return reply(400,"unrecognized_price");
  const customer=typeof sub.customer==="string"?sub.customer:sub.customer.id;
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.rpc("lnk_apply_subscription_event_staging",{p_event_id:event.id,p_event_type:event.type,p_event_created_at:new Date(event.created*1000).toISOString(),p_customer_id:customer,p_subscription_id:sub.id,p_plan_code:mapping.plan,p_billing_interval:mapping.interval,p_status:sub.status,p_period_end:item.current_period_end?new Date(item.current_period_end*1000).toISOString():null});
  if(error)return reply(500,"database_retry");
  return reply(200,typeof data==="string"?data:"processed");
 }catch{return reply(502,"stripe_retry")}
});
