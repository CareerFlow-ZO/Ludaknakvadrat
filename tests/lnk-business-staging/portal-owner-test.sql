BEGIN;
DO $qa$
DECLARE o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); c text:='cus_QA'||replace(t::text,'-','');
BEGIN
INSERT INTO auth.users(id,email,email_confirmed_at,aud,role) SELECT u,u::text||'@portal.example.test',now(),'authenticated','authenticated' FROM unnest(array[o,a,x]) u;
INSERT INTO lnk_core.tenants(id,legal_name,country_code) VALUES(t,'Portal QA','SI');
INSERT INTO lnk_core.memberships(tenant_id,user_id,role) VALUES(t,o,'owner'),(t,a,'admin');
INSERT INTO lnk_core.billing_accounts(tenant_id,stripe_customer_id,plan_code,billing_interval,subscription_status,livemode,current_period_end) VALUES(t,c,'pro','month','active',false,now()+interval '30 days');
EXECUTE 'set local role authenticated';
PERFORM set_config('request.jwt.claim.sub',o::text,true);
PERFORM set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
IF public.lnk_portal_customer_staging(t) IS DISTINCT FROM c THEN RAISE EXCEPTION 'owner denied'; END IF;
PERFORM set_config('request.jwt.claim.sub',a::text,true);
PERFORM set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
IF public.lnk_portal_customer_staging(t) IS NOT NULL THEN RAISE EXCEPTION 'admin leak'; END IF;
PERFORM set_config('request.jwt.claim.sub',x::text,true);
PERFORM set_config('request.jwt.claims',json_build_object('sub',x,'role','authenticated')::text,true);
IF public.lnk_portal_customer_staging(t) IS NOT NULL THEN RAISE EXCEPTION 'outsider leak'; END IF;
END;$qa$;
ROLLBACK;
SELECT 'PASS: owner-only portal mapping' AS result;