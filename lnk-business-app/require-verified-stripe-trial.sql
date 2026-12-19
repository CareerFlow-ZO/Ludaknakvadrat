-- LNK BUSINESS only. Require Stripe's verified subscription or trial, never a self-created trial record.
CREATE OR REPLACE FUNCTION lnk_business_live.ws_can_write(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT EXISTS (SELECT 1 FROM lnk_business_live.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid())
 AND EXISTS (SELECT 1 FROM lnk_business_live.billing_accounts b WHERE b.tenant_id=p_tenant AND b.livemode=true AND b.stripe_subscription_id IS NOT NULL AND b.subscription_status IN ('active','trialing') AND b.current_period_end>now());
$function$;