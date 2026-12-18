begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values ('d0c72000-0000-4000-8000-000000000001','billing-owner-qa@example.test',now(),now(),now()),('d0c72000-0000-4000-8000-000000000002','billing-member-qa@example.test',now(),now(),now());
insert into lnk_core.tenants(id,legal_name,country_code) values('d0c72000-0000-4000-8000-000000000010','QA staging billing','SI');
insert into lnk_core.memberships(tenant_id,user_id,role) values('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000001','owner'),('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000002','member');
set local role service_role;
do $t$ declare a uuid; b uuid; c text; begin
begin perform public.lnk_checkout_reserve_staging('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000002','start','month');raise exception 'member allowed';exception when insufficient_privilege then null;end;
select attempt_id into a from public.lnk_checkout_reserve_staging('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000001','start','month');
select attempt_id into b from public.lnk_checkout_reserve_staging('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000001','start','month');
if a is null or a<>b then raise exception 'reservation mismatch';end if;
select public.lnk_checkout_bind_customer_staging('d0c72000-0000-4000-8000-000000000010',a,'cus_QATEST2026') into c;
if c<>'cus_QATEST2026' then raise exception 'customer mismatch';end if;
perform public.lnk_checkout_bind_session_staging('d0c72000-0000-4000-8000-000000000010',a,'cs_test_QATEST2026');
select session_id into c from public.lnk_checkout_reserve_staging('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000001','start','month');
if c<>'cs_test_QATEST2026' then raise exception 'session mismatch';end if;
end $t$;
reset role; set local role authenticated;
do $t$ begin
begin perform public.lnk_checkout_reserve_staging('d0c72000-0000-4000-8000-000000000010','d0c72000-0000-4000-8000-000000000001','start','month');raise exception 'authenticated allowed';exception when insufficient_privilege then null;end;
end $t$;
reset role;select 'PASS: owner-only reservation, idempotency, customer and test session binding, no client RPC access' as result;rollback;