CREATE OR REPLACE FUNCTION lnk_core.portal_customer_staging(p_tenant uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT b.stripe_customer_id FROM lnk_core.billing_accounts b WHERE b.tenant_id=p_tenant AND b.livemode=false AND b.stripe_customer_id IS NOT NULL AND EXISTS (SELECT 1 FROM lnk_core.memberships m JOIN auth.users u ON u.id=m.user_id WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.role='owner' AND u.email_confirmed_at IS NOT NULL); $$;
REVOKE ALL ON FUNCTION lnk_core.portal_customer_staging(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lnk_core.portal_customer_staging(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.lnk_portal_customer_staging(p_tenant uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT lnk_core.portal_customer_staging(p_tenant); $$;
REVOKE ALL ON FUNCTION public.lnk_portal_customer_staging(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lnk_portal_customer_staging(uuid) TO authenticated;