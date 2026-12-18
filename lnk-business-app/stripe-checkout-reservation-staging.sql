create table lnk_core.checkout_attempts (
 tenant_id uuid primary key references lnk_core.tenants(id) on delete restrict,
 id uuid not null unique default gen_random_uuid(),
 plan_code text not null check(plan_code in ('start','pro','gastro','accounting_pro','all_in_one')),
 billing_interval text not null check(billing_interval in ('month','year')),
 stripe_session_id text unique check(stripe_session_id is null or stripe_session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 created_at timestamptz not null default now()
);
alter table lnk_core.checkout_attempts enable row level security;
revoke all on lnk_core.checkout_attempts from public,anon,authenticated;
grant select,insert,update on lnk_core.checkout_attempts to service_role;
create function public.lnk_checkout_reserve_staging(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql set search_path='' as $f$
declare a lnk_core.checkout_attempts%rowtype; b lnk_core.billing_accounts%rowtype;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if not exists(select 1 from lnk_core.tenants t join lnk_core.memberships m on m.tenant_id=t.id join auth.users u on u.id=m.user_id where t.id=p_tenant and t.country_code='SI' and m.user_id=p_actor and m.role='owner' and u.email_confirmed_at is not null) then raise exception 'Eligible verified SI owner required' using errcode='42501';end if;
 if p_plan not in ('start','pro','gastro','accounting_pro','all_in_one') or p_interval not in ('month','year') or (p_interval='year' and p_plan in ('accounting_pro','all_in_one')) then raise exception 'Invalid plan';end if;
 perform 1 from lnk_core.tenants t where t.id=p_tenant for update;
 select * into b from lnk_core.billing_accounts ba where ba.tenant_id=p_tenant;
 if b.stripe_subscription_id is not null or (b.subscription_status is not null and b.subscription_status<>'none') then raise exception 'Existing subscription';end if;
 insert into lnk_core.checkout_attempts(tenant_id,plan_code,billing_interval) values(p_tenant,p_plan,p_interval) on conflict(tenant_id) do nothing;
 select * into a from lnk_core.checkout_attempts ca where ca.tenant_id=p_tenant;
 if a.plan_code<>p_plan or a.billing_interval<>p_interval then raise exception 'Existing checkout attempt';end if;
 if a.stripe_session_id is null and a.created_at<now()-interval '23 hours' then raise exception 'Expired reservation requires server reconciliation';end if;
 return query select a.id,b.stripe_customer_id,a.stripe_session_id,a.created_at;
end;$f$;
create function public.lnk_checkout_bind_customer_staging(p_tenant uuid,p_attempt uuid,p_customer text)
returns text language plpgsql set search_path='' as $f$
declare result text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if p_customer !~ '^cus_[A-Za-z0-9]+$' or not exists(select 1 from lnk_core.checkout_attempts a where a.tenant_id=p_tenant and a.id=p_attempt) then raise exception 'Invalid customer binding';end if;
 insert into lnk_core.billing_accounts(tenant_id,stripe_customer_id,subscription_status,livemode) values(p_tenant,p_customer,'none',false) on conflict(tenant_id) do nothing;
 select b.stripe_customer_id into result from lnk_core.billing_accounts b where b.tenant_id=p_tenant;
 if result<>p_customer then raise exception 'Customer mismatch';end if;
 return result;
end;$f$;
create function public.lnk_checkout_bind_session_staging(p_tenant uuid,p_attempt uuid,p_session text)
returns text language plpgsql set search_path='' as $f$
declare result text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if p_session !~ '^cs_test_[A-Za-z0-9]+$' then raise exception 'Test session required';end if;
 update lnk_core.checkout_attempts a set stripe_session_id=p_session where a.tenant_id=p_tenant and a.id=p_attempt and (a.stripe_session_id is null or a.stripe_session_id=p_session) returning stripe_session_id into result;
 if result is null then raise exception 'Session mismatch';end if;
 return result;
end;$f$;
revoke all on function public.lnk_checkout_reserve_staging(uuid,uuid,text,text),public.lnk_checkout_bind_customer_staging(uuid,uuid,text),public.lnk_checkout_bind_session_staging(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.lnk_checkout_reserve_staging(uuid,uuid,text,text),public.lnk_checkout_bind_customer_staging(uuid,uuid,text),public.lnk_checkout_bind_session_staging(uuid,uuid,text) to service_role;

create function lnk_core.checkout_reserve(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql security definer set search_path='' as $f$
declare a lnk_core.checkout_attempts%rowtype; b lnk_core.billing_accounts%rowtype;
begin
 if not exists(select 1 from lnk_core.tenants t join lnk_core.memberships m on m.tenant_id=t.id join auth.users u on u.id=m.user_id where t.id=p_tenant and t.country_code='SI' and m.user_id=p_actor and m.role='owner' and u.email_confirmed_at is not null) then raise exception 'Eligible verified SI owner required' using errcode='42501';end if;
 if p_plan not in ('start','pro','gastro','accounting_pro','all_in_one') or p_interval not in ('month','year') or (p_interval='year' and p_plan in ('accounting_pro','all_in_one')) then raise exception 'Invalid plan';end if;
 perform 1 from lnk_core.tenants t where t.id=p_tenant for update;
 select * into b from lnk_core.billing_accounts ba where ba.tenant_id=p_tenant;
 if b.stripe_subscription_id is not null or (b.subscription_status is not null and b.subscription_status<>'none') then raise exception 'Existing subscription';end if;
 insert into lnk_core.checkout_attempts(tenant_id,plan_code,billing_interval) values(p_tenant,p_plan,p_interval) on conflict(tenant_id) do nothing;
 select * into a from lnk_core.checkout_attempts ca where ca.tenant_id=p_tenant;
 if a.plan_code<>p_plan or a.billing_interval<>p_interval then raise exception 'Existing checkout attempt';end if;
 if a.stripe_session_id is null and a.created_at<now()-interval '23 hours' then raise exception 'Expired reservation requires server reconciliation';end if;
 return query select a.id,b.stripe_customer_id,a.stripe_session_id,a.created_at;
end;$f$;
revoke all on function lnk_core.checkout_reserve(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function lnk_core.checkout_reserve(uuid,uuid,text,text) to service_role;
create or replace function public.lnk_checkout_reserve_staging(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql set search_path='' as $f$
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 return query select * from lnk_core.checkout_reserve(p_tenant,p_actor,p_plan,p_interval);
end;$f$;