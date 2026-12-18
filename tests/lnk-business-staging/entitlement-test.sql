-- Staging only. Transaction rolls back all fixtures.
begin;
do $test$
declare u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); trial uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid(); paid uuid:=gen_random_uuid(); old_id uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,email_confirmed_at,aud,role) values(u,u::text||'@entitlement.example.test',now(),'authenticated','authenticated'),(outsider,outsider::text||'@entitlement.example.test',now(),'authenticated','authenticated');
 insert into lnk_core.tenants(id,legal_name,country_code) values(trial,'QA entitlement trial','SI'),(expired,'QA entitlement expired','SI'),(paid,'QA entitlement paid','SI');
 insert into lnk_core.memberships(tenant_id,user_id,role) values(trial,u,'owner'),(expired,outsider,'owner'),(paid,u,'owner');
 insert into lnk_core.trials(tenant_id,activated_by,started_at,expires_at) values(trial,u,now()-interval '1 day',now()+interval '13 days'),(expired,outsider,now()-interval '15 days',now()-interval '1 day');
 insert into lnk_core.billing_accounts(tenant_id,stripe_customer_id,stripe_subscription_id,plan_code,billing_interval,subscription_status,livemode,current_period_end) values(paid,'cus_QA'||replace(paid::text,'-',''),'sub_QA'||replace(paid::text,'-',''),'pro','month','active',false,now()+interval '30 days');
 insert into lnk_core.workspace_projects(id,tenant_id,title,created_by) values(old_id,expired,'Preserved project',outsider);
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 if not public.lnk_ws_can_write(trial) or not public.lnk_ws_can_write(paid) or public.lnk_ws_can_write(expired) then raise exception 'trial / paid / outsider entitlement incorrect';end if;
 perform public.lnk_ws_create_project(trial,'Trial write',null);
 perform public.lnk_ws_create_project(paid,'Paid write',null);
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
 if public.lnk_ws_can_write(expired) then raise exception 'expired trial writable';end if;
 if (select count(*) from public.lnk_ws_projects(expired))<>1 then raise exception 'expired data not readable';end if;
 begin perform public.lnk_ws_create_project(expired,'Forbidden write',null);raise exception 'expired create allowed';exception when insufficient_privilege then null;end;
 if public.lnk_ws_update_project(old_id,'done') is not null then raise exception 'expired update allowed';end if;
 begin perform public.lnk_ws_invite(expired,'qa@example.test','member',null);raise exception 'expired invite allowed';exception when insufficient_privilege then null;end;
 begin perform public.lnk_ws_ai_reserve(expired);raise exception 'expired AI allowed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 update lnk_core.billing_accounts set subscription_status='canceled' where tenant_id=paid;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 if public.lnk_ws_can_write(paid) then raise exception 'canceled subscription writable';end if;
 execute 'reset role';
end $test$;

rollback;
select 'PASS: entitlement gates' as result;