-- Staging-only Stripe billing mapping; no real Stripe transactions.
begin;
create table lnk_core.billing_accounts(
 tenant_id uuid primary key references lnk_core.tenants(id) on delete restrict,
 stripe_customer_id text not null unique check(stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
 stripe_subscription_id text unique check(stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 plan_code text check(plan_code in ('start','pro','gastro','accounting_pro','all_in_one','enterprise')),
 billing_interval text check(billing_interval in ('month','year')),
 subscription_status text not null default 'none' check(subscription_status in ('none','incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused')),
 livemode boolean not null default false check(livemode=false),
 current_period_end timestamptz,
 updated_at timestamptz not null default now()
);
create table lnk_core.stripe_events(
 event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9]+$'),
 event_type text not null,
 stripe_created_at timestamptz not null,
 processed_at timestamptz not null default now(),
 livemode boolean not null default false check(livemode=false)
);
alter table lnk_core.billing_accounts enable row level security;
alter table lnk_core.stripe_events enable row level security;
revoke all on lnk_core.billing_accounts,lnk_core.stripe_events from public,anon,authenticated;
grant select(tenant_id,plan_code,billing_interval,subscription_status,current_period_end) on lnk_core.billing_accounts to authenticated;
create policy billing_member_read on lnk_core.billing_accounts for select to authenticated
 using(exists(select 1 from lnk_core.memberships m where m.tenant_id=billing_accounts.tenant_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin')));
grant usage on schema lnk_core to service_role;
grant select,insert,update on lnk_core.billing_accounts to service_role;
grant select,insert on lnk_core.stripe_events to service_role;
create function public.lnk_get_billing_status_staging(p_tenant_id uuid)
returns table(tenant_id uuid,plan_code text,billing_interval text,subscription_status text,current_period_end timestamptz)
language sql stable security invoker set search_path='' as $$
 select b.tenant_id,b.plan_code,b.billing_interval,b.subscription_status,b.current_period_end
 from lnk_core.billing_accounts b where b.tenant_id=p_tenant_id;
$$;
revoke all on function public.lnk_get_billing_status_staging(uuid) from public,anon,authenticated;
grant execute on function public.lnk_get_billing_status_staging(uuid) to authenticated;
commit;