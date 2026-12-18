
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values
 ('d0c71000-0000-4000-8000-000000000001','owner-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000002','employee-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000003','client-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000004','other-qa@example.test',now(),now(),now());
insert into lnk_core.tenants(id,legal_name,country_code) values('d0c71000-0000-4000-8000-000000000010','QA staging','SI'),('d0c71000-0000-4000-8000-000000000011','QA other','SI');
insert into lnk_core.memberships(tenant_id,user_id,role) values('d0c71000-0000-4000-8000-000000000010','d0c71000-0000-4000-8000-000000000001','owner'),('d0c71000-0000-4000-8000-000000000011','d0c71000-0000-4000-8000-000000000004','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000001',true);
do $test$ begin
 for i in 1..5 loop if not public.lnk_ws_ai_reserve('d0c71000-0000-4000-8000-000000000010') then raise exception 'early quota';end if;end loop;
 if public.lnk_ws_ai_reserve('d0c71000-0000-4000-8000-000000000010') then raise exception 'quota bypass';end if;
 begin perform public.lnk_ws_ai_reserve('d0c71000-0000-4000-8000-000000000011');raise exception 'cross-tenant access';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000003',true);
 begin perform public.lnk_ws_ai_reserve('d0c71000-0000-4000-8000-000000000010');raise exception 'client AI access';exception when insufficient_privilege then null;end;
end $test$;
reset role;select 'PASS: AI user quota, cross-tenant access and unauthorized access' as result; rollback;