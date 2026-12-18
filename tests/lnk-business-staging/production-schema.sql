-- Production release candidate. Dry-run tested against staging with rollback.
-- Do not apply until production backup, data migration plan, and release review are complete.
-- This adds a new namespace; it does not migrate legacy records.
BEGIN;
-- Isolated live schema; legacy tables are untouched.
-- Isolated live schema; legacy tables are untouched.

create schema lnk_business_live;
revoke all on schema lnk_business_live from public,anon,authenticated;
grant usage on schema lnk_business_live to authenticated;
create table lnk_business_live.tenants (
 id uuid primary key default gen_random_uuid(),
 legal_name text not null check(char_length(btrim(legal_name)) between 1 and 200),
 country_code text not null check(country_code in ('AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE')),
 created_at timestamptz not null default now()
);
create table lnk_business_live.memberships (
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 role text not null check(role in ('owner','admin','member','accountant','viewer')),
 created_at timestamptz not null default now(),
 primary key(tenant_id,user_id)
);
create index memberships_user_idx on lnk_business_live.memberships(user_id,tenant_id);
create table lnk_business_live.trials (
 tenant_id uuid primary key references lnk_business_live.tenants(id) on delete restrict,
 activated_by uuid unique not null references auth.users(id) on delete restrict,
 started_at timestamptz not null,
 expires_at timestamptz not null check(extract(epoch from (expires_at-started_at))=1209600)
);
alter table lnk_business_live.tenants enable row level security;
alter table lnk_business_live.memberships enable row level security;
alter table lnk_business_live.trials enable row level security;
revoke all on all tables in schema lnk_business_live from public,anon,authenticated;
grant select on lnk_business_live.tenants,lnk_business_live.memberships,lnk_business_live.trials to authenticated;
create policy membership_self_read on lnk_business_live.memberships for select to authenticated
 using (user_id=(select auth.uid()));
create policy tenant_member_read on lnk_business_live.tenants for select to authenticated
 using (exists(select 1 from lnk_business_live.memberships m where m.tenant_id=id and m.user_id=(select auth.uid())));
create policy trial_member_read on lnk_business_live.trials for select to authenticated
 using (exists(select 1 from lnk_business_live.memberships m where m.tenant_id=trials.tenant_id and m.user_id=(select auth.uid())));
-- Restricted definer: caller is verified directly from auth.users; no supplied actor or role.
-- All relation names qualified. The function creates only a tenant owned by the caller.
create function public.lnk_live_create_workspace_live(p_legal_name text,p_country_code text)
returns table(tenant_id uuid,trial_started_at timestamptz,trial_expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); new_id uuid; ts timestamptz;
begin
 if actor is null or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) then
   raise exception 'Verified login required' using errcode='42501';
 end if;
 if p_legal_name is null or char_length(btrim(p_legal_name)) not between 1 and 200 then
   raise exception 'Invalid company name' using errcode='22023';
 end if;
 -- Serialize creation for the same account; retrying cannot duplicate its trial.
 perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
 insert into lnk_business_live.tenants(legal_name,country_code) values(btrim(p_legal_name),upper(p_country_code)) returning id into new_id;
 insert into lnk_business_live.memberships(tenant_id,user_id,role) values(new_id,actor,'owner');
 if not exists(select 1 from lnk_business_live.trials t where t.activated_by=actor) then
   ts := clock_timestamp();
   insert into lnk_business_live.trials(tenant_id,activated_by,started_at,expires_at) values(new_id,actor,ts,ts+interval '336 hours');
 end if;
 return query select new_id,ts,case when ts is null then null else ts+interval '336 hours' end;
end $$;
revoke all on function public.lnk_live_create_workspace_live(text,text) from public,anon,authenticated;
grant execute on function public.lnk_live_create_workspace_live(text,text) to authenticated;
-- Clients have no direct write rights. Business tables, subscriptions, invitations,
-- owner transfer and paid-feature write gates are intentionally not yet migrated.



alter function public.lnk_live_create_workspace_live(text,text) set schema lnk_business_live;
revoke all on function lnk_business_live.lnk_live_create_workspace_live(text,text) from public,anon,authenticated;
grant execute on function lnk_business_live.lnk_live_create_workspace_live(text,text) to authenticated;
create function public.lnk_live_create_workspace_live(p_legal_name text,p_country_code text)
returns table(tenant_id uuid,trial_started_at timestamptz,trial_expires_at timestamptz)
language sql security invoker set search_path='' as $$
select * from lnk_business_live.lnk_live_create_workspace_live(p_legal_name,p_country_code);
$$;
revoke all on function public.lnk_live_create_workspace_live(text,text) from public,anon,authenticated;
grant execute on function public.lnk_live_create_workspace_live(text,text) to authenticated;



create function public.lnk_live_list_my_workspaces_live()
returns table(tenant_id uuid,legal_name text,country_code text,member_role text,trial_started_at timestamptz,trial_expires_at timestamptz,trial_status text,days_remaining integer)
language sql stable security invoker set search_path='' as $$
 select t.id,t.legal_name,t.country_code,m.role,tr.started_at,tr.expires_at,
 case when tr.tenant_id is null then 'not_eligible' when tr.expires_at>now() then 'trial' else 'expired' end,
 case when tr.expires_at>now() then ceil(extract(epoch from (tr.expires_at-now()))/86400)::integer else 0 end
 from lnk_business_live.memberships m join lnk_business_live.tenants t on t.id=m.tenant_id
 left join lnk_business_live.trials tr on tr.tenant_id=t.id
 where m.user_id=(select auth.uid()) order by t.created_at,t.id;
$$;
revoke all on function public.lnk_live_list_my_workspaces_live() from public,anon,authenticated;
grant execute on function public.lnk_live_list_my_workspaces_live() to authenticated;



create or replace function public.lnk_live_list_my_workspaces_live()
returns table(tenant_id uuid,legal_name text,country_code text,member_role text,trial_started_at timestamptz,trial_expires_at timestamptz,trial_status text,days_remaining integer)
language sql stable security invoker set search_path='' as $$
 select t.id,t.legal_name,t.country_code,m.role,tr.started_at,tr.expires_at,
 case when tr.tenant_id is null then 'not_eligible' when tr.expires_at>now() then 'trial' else 'expired' end,
 case when tr.expires_at>now() then least(14,ceil(extract(epoch from (tr.expires_at-now()))/86400)::integer) else 0 end
 from lnk_business_live.memberships m join lnk_business_live.tenants t on t.id=m.tenant_id
 left join lnk_business_live.trials tr on tr.tenant_id=t.id
 where m.user_id=(select auth.uid()) order by t.created_at,t.id;
$$;
revoke all on function public.lnk_live_list_my_workspaces_live() from public,anon,authenticated;
grant execute on function public.lnk_live_list_my_workspaces_live() to authenticated;


-- Isolated live schema; legacy tables are untouched.

create table lnk_business_live.billing_accounts(
 tenant_id uuid primary key references lnk_business_live.tenants(id) on delete restrict,
 stripe_customer_id text not null unique check(stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
 stripe_subscription_id text unique check(stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
 plan_code text check(plan_code in ('start','pro','gastro','enterprise')),
 billing_interval text check(billing_interval in ('month','year')),
 subscription_status text not null default 'none' check(subscription_status in ('none','incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused')),
 livemode boolean not null default true check(livemode=true),
 current_period_end timestamptz,
 updated_at timestamptz not null default now()
);
create table lnk_business_live.stripe_events(
 event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9]+$'),
 event_type text not null,
 stripe_created_at timestamptz not null,
 processed_at timestamptz not null default now(),
 livemode boolean not null default true check(livemode=true)
);
alter table lnk_business_live.billing_accounts enable row level security;
alter table lnk_business_live.stripe_events enable row level security;
revoke all on lnk_business_live.billing_accounts,lnk_business_live.stripe_events from public,anon,authenticated;
grant select(tenant_id,plan_code,billing_interval,subscription_status,current_period_end) on lnk_business_live.billing_accounts to authenticated;
create policy billing_member_read on lnk_business_live.billing_accounts for select to authenticated
 using(exists(select 1 from lnk_business_live.memberships m where m.tenant_id=billing_accounts.tenant_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin')));
grant usage on schema lnk_business_live to service_role;
grant select,insert,update on lnk_business_live.billing_accounts to service_role;
grant select,insert on lnk_business_live.stripe_events to service_role;
create function public.lnk_live_get_billing_status_live(p_tenant_id uuid)
returns table(tenant_id uuid,plan_code text,billing_interval text,subscription_status text,current_period_end timestamptz)
language sql stable security invoker set search_path='' as $$
 select b.tenant_id,b.plan_code,b.billing_interval,b.subscription_status,b.current_period_end
 from lnk_business_live.billing_accounts b where b.tenant_id=p_tenant_id;
$$;
revoke all on function public.lnk_live_get_billing_status_live(uuid) from public,anon,authenticated;
grant execute on function public.lnk_live_get_billing_status_live(uuid) to authenticated;


create policy stripe_events_client_deny on lnk_business_live.stripe_events as restrictive for all to anon,authenticated using(false) with check(false);


alter table lnk_business_live.billing_accounts add column last_event_created_at timestamptz;
create function public.lnk_live_apply_subscription_event_live(
 p_event_id text,p_event_type text,p_event_created_at timestamptz,p_customer_id text,p_subscription_id text,
 p_plan_code text,p_billing_interval text,p_status text,p_period_end timestamptz)
returns text language plpgsql security invoker set search_path='' as $$
declare b lnk_business_live.billing_accounts%rowtype; inserted text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_event_created_at is null or p_event_type not like 'customer.subscription.%' or p_subscription_id is null then
 raise exception 'Unsupported billing event' using errcode='22023'; end if;
 select * into b from lnk_business_live.billing_accounts where stripe_customer_id=p_customer_id for update;
 if not found then return 'unmapped_customer'; end if;
 if b.stripe_subscription_id is not null and b.stripe_subscription_id<>p_subscription_id then return 'subscription_mismatch'; end if;
 insert into lnk_business_live.stripe_events(event_id,event_type,stripe_created_at) values(p_event_id,p_event_type,p_event_created_at)
 on conflict(event_id) do nothing returning event_id into inserted;
 if inserted is null then return 'duplicate'; end if;
 if b.last_event_created_at is not null and b.last_event_created_at>p_event_created_at then return 'stale'; end if;
 update lnk_business_live.billing_accounts set stripe_subscription_id=p_subscription_id,plan_code=p_plan_code,
 billing_interval=p_billing_interval,subscription_status=p_status,current_period_end=p_period_end,
 last_event_created_at=p_event_created_at,updated_at=clock_timestamp() where tenant_id=b.tenant_id;
 return 'applied';
end $$;
revoke all on function public.lnk_live_apply_subscription_event_live(text,text,timestamptz,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.lnk_live_apply_subscription_event_live(text,text,timestamptz,text,text,text,text,text,timestamptz) to service_role;



create table if not exists lnk_business_live.workspace_projects (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_business_live.tenants(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 160),
 status text not null default 'planned' check (status in ('planned','active','done','blocked')),
 due_date date, created_by uuid not null default auth.uid() references auth.users(id), created_at timestamptz not null default now(),
 unique(tenant_id,id)
);
create table if not exists lnk_business_live.workspace_records (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_business_live.tenants(id) on delete cascade,
 project_id uuid, kind text not null check(kind in ('task','lead','message','invoice_draft')),
 title text not null check(char_length(btrim(title)) between 1 and 2000),
 state text not null check (
 (kind='task' and state in ('todo','doing','done','blocked')) or
 (kind='lead' and state in ('new','contacted','proposal','won','lost')) or
 (kind='message' and state='sent') or
 (kind='invoice_draft' and state in ('draft','pending','confirmed_manual'))
 ),
 amount_cents bigint not null default 0 check(amount_cents between 0 and 99999999999),
 created_by uuid not null default auth.uid() references auth.users(id), created_at timestamptz not null default now(),
 foreign key(tenant_id,project_id) references lnk_business_live.workspace_projects(tenant_id,id),
 check((kind='task' and project_id is not null) or kind<>'task'),
 check(kind in ('lead','invoice_draft') or amount_cents=0)
);
create table if not exists lnk_business_live.workspace_invites (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_business_live.tenants(id) on delete cascade,
 project_id uuid, email text not null check(char_length(email) between 3 and 254 and email=lower(btrim(email))),
 role text not null check(role in ('member','accountant','viewer','client')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 expires_at timestamptz not null default(now()+interval '7 days'), accepted_at timestamptz, revoked_at timestamptz,
 foreign key(tenant_id,project_id) references lnk_business_live.workspace_projects(tenant_id,id),
 check((role='client' and project_id is not null) or (role<>'client' and project_id is null))
);
create table if not exists lnk_business_live.workspace_client_access (
 tenant_id uuid not null, project_id uuid not null, user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now(), primary key(tenant_id,project_id,user_id),
 foreign key(tenant_id,project_id) references lnk_business_live.workspace_projects(tenant_id,id) on delete cascade
);
create index if not exists workspace_projects_tenant_idx on lnk_business_live.workspace_projects(tenant_id,created_at desc);
create index if not exists workspace_records_tenant_kind_idx on lnk_business_live.workspace_records(tenant_id,kind,created_at desc);
create index if not exists workspace_invites_address_idx on lnk_business_live.workspace_invites(email,expires_at);
create index if not exists workspace_client_access_user_idx on lnk_business_live.workspace_client_access(user_id,tenant_id);
alter table lnk_business_live.workspace_projects enable row level security;
alter table lnk_business_live.workspace_records enable row level security;
alter table lnk_business_live.workspace_invites enable row level security;
alter table lnk_business_live.workspace_client_access enable row level security;
revoke all on lnk_business_live.workspace_projects,lnk_business_live.workspace_records,lnk_business_live.workspace_invites,lnk_business_live.workspace_client_access from public,anon,authenticated;
grant select,insert,update on lnk_business_live.workspace_projects,lnk_business_live.workspace_records to authenticated;
grant select on lnk_business_live.workspace_client_access to authenticated;
create or replace function lnk_business_live.workspace_role(p_tenant uuid) returns text language sql stable set search_path='' as $f$
 select m.role from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=(select auth.uid())
$f$;
revoke all on function lnk_business_live.workspace_role(uuid) from public,anon;
grant execute on function lnk_business_live.workspace_role(uuid) to authenticated;
create policy ws_client_self on lnk_business_live.workspace_client_access for select to authenticated using(user_id=(select auth.uid()));
create policy ws_projects_read on lnk_business_live.workspace_projects for select to authenticated using(
 lnk_business_live.workspace_role(tenant_id) is not null or exists(select 1 from lnk_business_live.workspace_client_access a where a.tenant_id=workspace_projects.tenant_id and a.project_id=workspace_projects.id and a.user_id=(select auth.uid()))
);
create policy ws_projects_insert on lnk_business_live.workspace_projects for insert to authenticated with check(
 lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member') and created_by=(select auth.uid())
);
create policy ws_projects_update on lnk_business_live.workspace_projects for update to authenticated using(
 lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member')
) with check(lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member'));
create policy ws_records_read on lnk_business_live.workspace_records for select to authenticated using(
 case when kind='invoice_draft' then lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member','accountant','viewer') end
);
create policy ws_records_insert on lnk_business_live.workspace_records for insert to authenticated with check(
 created_by=(select auth.uid()) and
 case when kind='invoice_draft' then lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member') end
);
create policy ws_records_update on lnk_business_live.workspace_records for update to authenticated using(
 case when kind='invoice_draft' then lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member') end
) with check(case when kind='invoice_draft' then lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_business_live.workspace_role(tenant_id) in ('owner','admin','member') end);
-- Limit mutable columns, never permit reassigning tenant or author.
revoke update on lnk_business_live.workspace_projects,lnk_business_live.workspace_records from authenticated;
grant update(title,status,due_date) on lnk_business_live.workspace_projects to authenticated;
grant update(title,state,amount_cents) on lnk_business_live.workspace_records to authenticated;
create or replace function public.lnk_live_ws_projects(p_tenant uuid) returns setof lnk_business_live.workspace_projects language sql stable set search_path='' as $f$
 select * from lnk_business_live.workspace_projects where tenant_id=p_tenant order by created_at desc limit 200
$f$;
create or replace function public.lnk_live_ws_records(p_tenant uuid) returns setof lnk_business_live.workspace_records language sql stable set search_path='' as $f$
 select * from lnk_business_live.workspace_records where tenant_id=p_tenant order by created_at desc limit 300
$f$;
create or replace function public.lnk_live_ws_create_project(p_tenant uuid,p_title text,p_due date default null) returns uuid language sql set search_path='' as $f$
 insert into lnk_business_live.workspace_projects(tenant_id,title,due_date) values(p_tenant,btrim(p_title),p_due) returning id
$f$;
create or replace function public.lnk_live_ws_create_record(p_tenant uuid,p_kind text,p_title text,p_state text,p_amount bigint default 0,p_project uuid default null) returns uuid language sql set search_path='' as $f$
 insert into lnk_business_live.workspace_records(tenant_id,kind,title,state,amount_cents,project_id) values(p_tenant,p_kind,btrim(p_title),p_state,p_amount,p_project) returning id
$f$;
create or replace function public.lnk_live_ws_update_project(p_id uuid,p_state text) returns uuid language sql set search_path='' as $f$
 update lnk_business_live.workspace_projects set status=p_state where id=p_id returning id
$f$;
create or replace function public.lnk_live_ws_update_record(p_id uuid,p_state text) returns uuid language sql set search_path='' as $f$
 update lnk_business_live.workspace_records set state=p_state where id=p_id returning id
$f$;
-- Private definer routines: exact verified-email matching, only owner grants access, no anonymous execution.
create or replace function lnk_business_live.ws_invite(p_tenant uuid,p_email text,p_role text,p_project uuid default null) returns uuid language plpgsql security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); new_id uuid; normalized text:=lower(btrim(p_email));
begin
 if actor is null or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) or not exists(select 1 from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=actor and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 if normalized is null or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(normalized)>254 then raise exception 'Invalid email';end if;
 if p_role not in ('member','accountant','viewer','client') then raise exception 'Invalid role';end if;
 if p_role='client' and not exists(select 1 from lnk_business_live.workspace_projects p where p.tenant_id=p_tenant and p.id=p_project) then raise exception 'Invalid project';end if;
 insert into lnk_business_live.workspace_invites(tenant_id,project_id,email,role,created_by) values(p_tenant,p_project,normalized,p_role,actor) returning id into new_id;
 return new_id;
end $f$;
create or replace function lnk_business_live.ws_my_invites() returns table(id uuid,tenant_id uuid,legal_name text,project_id uuid,role text,expires_at timestamptz) language sql stable security definer set search_path='' as $f$
 select i.id,i.tenant_id,t.legal_name,i.project_id,i.role,i.expires_at from lnk_business_live.workspace_invites i join lnk_business_live.tenants t on t.id=i.tenant_id join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null and lower(u.email)=i.email
 where i.revoked_at is null and i.accepted_at is null and i.expires_at>now() order by i.created_at desc limit 100
$f$;
create or replace function lnk_business_live.ws_accept(p_invite uuid) returns uuid language plpgsql security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); inv lnk_business_live.workspace_invites%rowtype;
begin
 select i.* into inv from lnk_business_live.workspace_invites i join auth.users u on u.id=actor and u.email_confirmed_at is not null and lower(u.email)=i.email where i.id=p_invite and i.revoked_at is null and i.accepted_at is null and i.expires_at>now() for update of i;
 if not found then raise exception 'Invite unavailable' using errcode='42501';end if;
 if inv.role='client' then insert into lnk_business_live.workspace_client_access(tenant_id,project_id,user_id) values(inv.tenant_id,inv.project_id,actor) on conflict do nothing;
 else insert into lnk_business_live.memberships(tenant_id,user_id,role) values(inv.tenant_id,actor,inv.role) on conflict do nothing; end if;
 update lnk_business_live.workspace_invites set accepted_at=now() where id=inv.id;
 return inv.tenant_id;
end $f$;
create or replace function lnk_business_live.ws_owner_invites(p_tenant uuid) returns table(id uuid,email text,role text,project_id uuid,expires_at timestamptz,accepted_at timestamptz,revoked_at timestamptz) language sql stable security definer set search_path='' as $f$
 select i.id,i.email,i.role,i.project_id,i.expires_at,i.accepted_at,i.revoked_at from lnk_business_live.workspace_invites i where i.tenant_id=p_tenant and exists(select 1 from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') order by i.created_at desc limit 100
$f$;
create or replace function lnk_business_live.ws_revoke_invite(p_invite uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 update lnk_business_live.workspace_invites i set revoked_at=now() where i.id=p_invite and i.accepted_at is null and i.revoked_at is null and exists(select 1 from lnk_business_live.memberships m where m.tenant_id=i.tenant_id and m.user_id=auth.uid() and m.role='owner');return found;
end $f$;
create or replace function lnk_business_live.ws_members(p_tenant uuid) returns table(user_id uuid,role text,email text) language sql stable security definer set search_path='' as $f$
 select m.user_id,m.role,u.email::text from lnk_business_live.memberships m join auth.users u on u.id=m.user_id where m.tenant_id=p_tenant and exists(select 1 from lnk_business_live.memberships o where o.tenant_id=p_tenant and o.user_id=auth.uid() and o.role='owner') order by m.created_at limit 100
$f$;
create or replace function lnk_business_live.ws_remove_member(p_tenant uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 if not exists(select 1 from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 delete from lnk_business_live.memberships where tenant_id=p_tenant and user_id=p_user and role<>'owner';return found;
end $f$;
create or replace function lnk_business_live.ws_client_projects() returns table(tenant_id uuid,project_id uuid,title text,status text,due_date date) language sql stable set search_path='' as $f$
 select p.tenant_id,p.id,p.title,p.status,p.due_date from lnk_business_live.workspace_projects p join lnk_business_live.workspace_client_access a on a.tenant_id=p.tenant_id and a.project_id=p.id where a.user_id=(select auth.uid()) limit 100
$f$;
create or replace function lnk_business_live.ws_client_members(p_tenant uuid) returns table(project_id uuid,user_id uuid,email text) language sql stable security definer set search_path='' as $f$
 select a.project_id,a.user_id,u.email::text from lnk_business_live.workspace_client_access a join auth.users u on u.id=a.user_id where a.tenant_id=p_tenant and exists(select 1 from lnk_business_live.memberships o where o.tenant_id=p_tenant and o.user_id=auth.uid() and o.role='owner') limit 100
$f$;
create or replace function lnk_business_live.ws_remove_client(p_tenant uuid,p_project uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 if not exists(select 1 from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 delete from lnk_business_live.workspace_client_access where tenant_id=p_tenant and project_id=p_project and user_id=p_user;return found;
end $f$;
create or replace function public.lnk_live_ws_invite(p_tenant uuid,p_email text,p_role text,p_project uuid default null) returns uuid language sql set search_path='' as $f$ select lnk_business_live.ws_invite(p_tenant,p_email,p_role,p_project); $f$;
revoke all on function lnk_business_live.ws_invite(uuid,text,text,uuid),public.lnk_live_ws_invite(uuid,text,text,uuid) from public,anon;
grant execute on function lnk_business_live.ws_invite(uuid,text,text,uuid),public.lnk_live_ws_invite(uuid,text,text,uuid) to authenticated;
create or replace function public.lnk_live_ws_my_invites() returns table(id uuid,tenant_id uuid,legal_name text,project_id uuid,role text,expires_at timestamptz) language sql set search_path='' as $f$ select * from lnk_business_live.ws_my_invites(); $f$;
revoke all on function lnk_business_live.ws_my_invites(),public.lnk_live_ws_my_invites() from public,anon;
grant execute on function lnk_business_live.ws_my_invites(),public.lnk_live_ws_my_invites() to authenticated;
create or replace function public.lnk_live_ws_accept(p_invite uuid) returns uuid language sql set search_path='' as $f$ select lnk_business_live.ws_accept(p_invite); $f$;
revoke all on function lnk_business_live.ws_accept(uuid),public.lnk_live_ws_accept(uuid) from public,anon;
grant execute on function lnk_business_live.ws_accept(uuid),public.lnk_live_ws_accept(uuid) to authenticated;
create or replace function public.lnk_live_ws_owner_invites(p_tenant uuid) returns table(id uuid,email text,role text,project_id uuid,expires_at timestamptz,accepted_at timestamptz,revoked_at timestamptz) language sql set search_path='' as $f$ select * from lnk_business_live.ws_owner_invites(p_tenant); $f$;
revoke all on function lnk_business_live.ws_owner_invites(uuid),public.lnk_live_ws_owner_invites(uuid) from public,anon;
grant execute on function lnk_business_live.ws_owner_invites(uuid),public.lnk_live_ws_owner_invites(uuid) to authenticated;
create or replace function public.lnk_live_ws_revoke_invite(p_invite uuid) returns boolean language sql set search_path='' as $f$ select lnk_business_live.ws_revoke_invite(p_invite); $f$;
revoke all on function lnk_business_live.ws_revoke_invite(uuid),public.lnk_live_ws_revoke_invite(uuid) from public,anon;
grant execute on function lnk_business_live.ws_revoke_invite(uuid),public.lnk_live_ws_revoke_invite(uuid) to authenticated;
create or replace function public.lnk_live_ws_members(p_tenant uuid) returns table(user_id uuid,role text,email text) language sql set search_path='' as $f$ select * from lnk_business_live.ws_members(p_tenant); $f$;
revoke all on function lnk_business_live.ws_members(uuid),public.lnk_live_ws_members(uuid) from public,anon;
grant execute on function lnk_business_live.ws_members(uuid),public.lnk_live_ws_members(uuid) to authenticated;
create or replace function public.lnk_live_ws_remove_member(p_tenant uuid,p_user uuid) returns boolean language sql set search_path='' as $f$ select lnk_business_live.ws_remove_member(p_tenant,p_user); $f$;
revoke all on function lnk_business_live.ws_remove_member(uuid,uuid),public.lnk_live_ws_remove_member(uuid,uuid) from public,anon;
grant execute on function lnk_business_live.ws_remove_member(uuid,uuid),public.lnk_live_ws_remove_member(uuid,uuid) to authenticated;
create or replace function public.lnk_live_ws_client_projects() returns table(tenant_id uuid,project_id uuid,title text,status text,due_date date) language sql set search_path='' as $f$ select * from lnk_business_live.ws_client_projects(); $f$;
revoke all on function lnk_business_live.ws_client_projects(),public.lnk_live_ws_client_projects() from public,anon;
grant execute on function lnk_business_live.ws_client_projects(),public.lnk_live_ws_client_projects() to authenticated;
create or replace function public.lnk_live_ws_client_members(p_tenant uuid) returns table(project_id uuid,user_id uuid,email text) language sql set search_path='' as $f$ select * from lnk_business_live.ws_client_members(p_tenant); $f$;
revoke all on function lnk_business_live.ws_client_members(uuid),public.lnk_live_ws_client_members(uuid) from public,anon;
grant execute on function lnk_business_live.ws_client_members(uuid),public.lnk_live_ws_client_members(uuid) to authenticated;
create or replace function public.lnk_live_ws_remove_client(p_tenant uuid,p_project uuid,p_user uuid) returns boolean language sql set search_path='' as $f$ select lnk_business_live.ws_remove_client(p_tenant,p_project,p_user); $f$;
revoke all on function lnk_business_live.ws_remove_client(uuid,uuid,uuid),public.lnk_live_ws_remove_client(uuid,uuid,uuid) from public,anon;
grant execute on function lnk_business_live.ws_remove_client(uuid,uuid,uuid),public.lnk_live_ws_remove_client(uuid,uuid,uuid) to authenticated;
revoke all on function public.lnk_live_ws_projects(uuid) from public,anon;
grant execute on function public.lnk_live_ws_projects(uuid) to authenticated;
revoke all on function public.lnk_live_ws_records(uuid) from public,anon;
grant execute on function public.lnk_live_ws_records(uuid) to authenticated;
revoke all on function public.lnk_live_ws_create_project(uuid,text,date) from public,anon;
grant execute on function public.lnk_live_ws_create_project(uuid,text,date) to authenticated;
revoke all on function public.lnk_live_ws_create_record(uuid,text,text,text,bigint,uuid) from public,anon;
grant execute on function public.lnk_live_ws_create_record(uuid,text,text,text,bigint,uuid) to authenticated;
revoke all on function public.lnk_live_ws_update_project(uuid,text) from public,anon;
grant execute on function public.lnk_live_ws_update_project(uuid,text) to authenticated;
revoke all on function public.lnk_live_ws_update_record(uuid,text) from public,anon;
grant execute on function public.lnk_live_ws_update_record(uuid,text) to authenticated;


create table lnk_business_live.workspace_ai_usage (
 id bigint generated always as identity primary key,
 actor uuid not null references auth.users(id) on delete cascade,
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table lnk_business_live.workspace_ai_usage enable row level security;
revoke all on lnk_business_live.workspace_ai_usage from public,anon,authenticated;
create index on lnk_business_live.workspace_ai_usage(created_at);
create index on lnk_business_live.workspace_ai_usage(actor,created_at);
create function lnk_business_live.ws_ai_reserve(p_tenant uuid) returns boolean language plpgsql security definer set search_path='' as $f$
declare actor_id uuid:=auth.uid(); day_start timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if actor_id is null or not exists(select 1 from auth.users where id=actor_id and email_confirmed_at is not null) or not exists(select 1 from lnk_business_live.memberships where tenant_id=p_tenant and user_id=actor_id and role in ('owner','admin','member','accountant')) then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(1967881202);
 if (select count(*) from lnk_business_live.workspace_ai_usage where created_at>=day_start)>=20 or (select count(*) from lnk_business_live.workspace_ai_usage where actor=actor_id and created_at>=day_start)>=5 then return false;end if;
 insert into lnk_business_live.workspace_ai_usage(actor,tenant_id) values(actor_id,p_tenant);
 return true;
end;$f$;
revoke all on function lnk_business_live.ws_ai_reserve(uuid) from public,anon;
grant execute on function lnk_business_live.ws_ai_reserve(uuid) to authenticated;
create function public.lnk_live_ws_ai_reserve(p_tenant uuid) returns boolean language sql set search_path='' as $f$ select lnk_business_live.ws_ai_reserve(p_tenant);$f$;
revoke all on function public.lnk_live_ws_ai_reserve(uuid) from public,anon;
grant execute on function public.lnk_live_ws_ai_reserve(uuid) to authenticated;

create table lnk_business_live.checkout_attempts (
 tenant_id uuid primary key references lnk_business_live.tenants(id) on delete restrict,
 id uuid not null unique default gen_random_uuid(),
 plan_code text not null check(plan_code in ('start','pro','gastro')),
 billing_interval text not null check(billing_interval in ('month','year')),
 stripe_session_id text unique check(stripe_session_id is null or stripe_session_id ~ '^cs_live_[A-Za-z0-9]+$'),
 created_at timestamptz not null default now()
);
alter table lnk_business_live.checkout_attempts enable row level security;
revoke all on lnk_business_live.checkout_attempts from public,anon,authenticated;
grant select,insert,update on lnk_business_live.checkout_attempts to service_role;
create function public.lnk_live_checkout_reserve_live(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql set search_path='' as $f$
declare a lnk_business_live.checkout_attempts%rowtype; b lnk_business_live.billing_accounts%rowtype;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if not exists(select 1 from lnk_business_live.tenants t join lnk_business_live.memberships m on m.tenant_id=t.id join auth.users u on u.id=m.user_id where t.id=p_tenant and t.country_code='SI' and m.user_id=p_actor and m.role='owner' and u.email_confirmed_at is not null) then raise exception 'Eligible verified SI owner required' using errcode='42501';end if;
 if p_plan not in ('start','pro','gastro') or p_interval not in ('month','year') then raise exception 'Invalid plan';end if;
 perform 1 from lnk_business_live.tenants t where t.id=p_tenant for update;
 select * into b from lnk_business_live.billing_accounts ba where ba.tenant_id=p_tenant;
 if b.stripe_subscription_id is not null or (b.subscription_status is not null and b.subscription_status<>'none') then raise exception 'Existing subscription';end if;
 insert into lnk_business_live.checkout_attempts(tenant_id,plan_code,billing_interval) values(p_tenant,p_plan,p_interval) on conflict(tenant_id) do nothing;
 select * into a from lnk_business_live.checkout_attempts ca where ca.tenant_id=p_tenant;
 if a.plan_code<>p_plan or a.billing_interval<>p_interval then raise exception 'Existing checkout attempt';end if;
 if a.stripe_session_id is null and a.created_at<now()-interval '23 hours' then raise exception 'Expired reservation requires server reconciliation';end if;
 return query select a.id,b.stripe_customer_id,a.stripe_session_id,a.created_at;
end;$f$;
create function public.lnk_live_checkout_bind_customer_live(p_tenant uuid,p_attempt uuid,p_customer text)
returns text language plpgsql set search_path='' as $f$
declare result text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if p_customer !~ '^cus_[A-Za-z0-9]+$' or not exists(select 1 from lnk_business_live.checkout_attempts a where a.tenant_id=p_tenant and a.id=p_attempt) then raise exception 'Invalid customer binding';end if;
 insert into lnk_business_live.billing_accounts(tenant_id,stripe_customer_id,subscription_status,livemode) values(p_tenant,p_customer,'none',true) on conflict(tenant_id) do nothing;
 select b.stripe_customer_id into result from lnk_business_live.billing_accounts b where b.tenant_id=p_tenant;
 if result<>p_customer then raise exception 'Customer mismatch';end if;
 return result;
end;$f$;
create function public.lnk_live_checkout_bind_session_live(p_tenant uuid,p_attempt uuid,p_session text)
returns text language plpgsql set search_path='' as $f$
declare result text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 if p_session !~ '^cs_live_[A-Za-z0-9]+$' then raise exception 'Live session required';end if;
 update lnk_business_live.checkout_attempts a set stripe_session_id=p_session where a.tenant_id=p_tenant and a.id=p_attempt and (a.stripe_session_id is null or a.stripe_session_id=p_session) returning stripe_session_id into result;
 if result is null then raise exception 'Session mismatch';end if;
 return result;
end;$f$;
revoke all on function public.lnk_live_checkout_reserve_live(uuid,uuid,text,text),public.lnk_live_checkout_bind_customer_live(uuid,uuid,text),public.lnk_live_checkout_bind_session_live(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.lnk_live_checkout_reserve_live(uuid,uuid,text,text),public.lnk_live_checkout_bind_customer_live(uuid,uuid,text),public.lnk_live_checkout_bind_session_live(uuid,uuid,text) to service_role;


create function lnk_business_live.checkout_reserve(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql security definer set search_path='' as $f$
declare a lnk_business_live.checkout_attempts%rowtype; b lnk_business_live.billing_accounts%rowtype;
begin
 if not exists(select 1 from lnk_business_live.tenants t join lnk_business_live.memberships m on m.tenant_id=t.id join auth.users u on u.id=m.user_id where t.id=p_tenant and t.country_code='SI' and m.user_id=p_actor and m.role='owner' and u.email_confirmed_at is not null) then raise exception 'Eligible verified SI owner required' using errcode='42501';end if;
 if p_plan not in ('start','pro','gastro') or p_interval not in ('month','year') then raise exception 'Invalid plan';end if;
 perform 1 from lnk_business_live.tenants t where t.id=p_tenant for update;
 select * into b from lnk_business_live.billing_accounts ba where ba.tenant_id=p_tenant;
 if b.stripe_subscription_id is not null or (b.subscription_status is not null and b.subscription_status<>'none') then raise exception 'Existing subscription';end if;
 insert into lnk_business_live.checkout_attempts(tenant_id,plan_code,billing_interval) values(p_tenant,p_plan,p_interval) on conflict(tenant_id) do nothing;
 select * into a from lnk_business_live.checkout_attempts ca where ca.tenant_id=p_tenant;
 if a.plan_code<>p_plan or a.billing_interval<>p_interval then raise exception 'Existing checkout attempt';end if;
 if a.stripe_session_id is null and a.created_at<now()-interval '23 hours' then raise exception 'Expired reservation requires server reconciliation';end if;
 return query select a.id,b.stripe_customer_id,a.stripe_session_id,a.created_at;
end;$f$;
revoke all on function lnk_business_live.checkout_reserve(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function lnk_business_live.checkout_reserve(uuid,uuid,text,text) to service_role;
create or replace function public.lnk_live_checkout_reserve_live(p_tenant uuid,p_actor uuid,p_plan text,p_interval text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql set search_path='' as $f$
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501';end if;
 return query select * from lnk_business_live.checkout_reserve(p_tenant,p_actor,p_plan,p_interval);
end;$f$;

CREATE OR REPLACE FUNCTION lnk_business_live.ws_can_write(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT EXISTS (SELECT 1 FROM lnk_business_live.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid())
AND (EXISTS (SELECT 1 FROM lnk_business_live.trials t WHERE t.tenant_id=p_tenant AND t.started_at<=now() AND t.expires_at>now())
OR EXISTS (SELECT 1 FROM lnk_business_live.billing_accounts b WHERE b.tenant_id=p_tenant AND b.livemode=true AND b.subscription_status IN ('active','trialing') AND b.current_period_end>now())); $$;
REVOKE ALL ON FUNCTION lnk_business_live.ws_can_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lnk_business_live.ws_can_write(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.lnk_live_ws_can_write(p_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT lnk_business_live.ws_can_write(p_tenant); $$;
REVOKE ALL ON FUNCTION public.lnk_live_ws_can_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lnk_live_ws_can_write(uuid) TO authenticated;
CREATE POLICY ws_projects_entitled_insert ON lnk_business_live.workspace_projects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (lnk_business_live.ws_can_write(tenant_id));
CREATE POLICY ws_projects_entitled_update ON lnk_business_live.workspace_projects AS RESTRICTIVE FOR UPDATE TO authenticated USING (lnk_business_live.ws_can_write(tenant_id)) WITH CHECK (lnk_business_live.ws_can_write(tenant_id));
CREATE POLICY ws_records_entitled_insert ON lnk_business_live.workspace_records AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (lnk_business_live.ws_can_write(tenant_id));
CREATE POLICY ws_records_entitled_update ON lnk_business_live.workspace_records AS RESTRICTIVE FOR UPDATE TO authenticated USING (lnk_business_live.ws_can_write(tenant_id)) WITH CHECK (lnk_business_live.ws_can_write(tenant_id));
CREATE OR REPLACE FUNCTION lnk_business_live.ws_ai_reserve(p_tenant uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid:=auth.uid(); day_start timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if not lnk_business_live.ws_can_write(p_tenant) then raise exception 'Preizkus je potekel. Potrebna je aktivna naročnina.' using errcode='42501';end if;
 if actor_id is null or not exists(select 1 from auth.users where id=actor_id and email_confirmed_at is not null) or not exists(select 1 from lnk_business_live.memberships where tenant_id=p_tenant and user_id=actor_id and role in ('owner','admin','member','accountant')) then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(1967881202);
 if (select count(*) from lnk_business_live.workspace_ai_usage where created_at>=day_start)>=20 or (select count(*) from lnk_business_live.workspace_ai_usage where actor=actor_id and created_at>=day_start)>=5 then return false;end if;
 insert into lnk_business_live.workspace_ai_usage(actor,tenant_id) values(actor_id,p_tenant);
 return true;
end;$function$
;

CREATE OR REPLACE FUNCTION lnk_business_live.ws_invite(p_tenant uuid, p_email text, p_role text, p_project uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); new_id uuid; normalized text:=lower(btrim(p_email));
begin
 if not lnk_business_live.ws_can_write(p_tenant) then raise exception 'Preizkus je potekel. Potrebna je aktivna naročnina.' using errcode='42501';end if;
 if actor is null or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) or not exists(select 1 from lnk_business_live.memberships m where m.tenant_id=p_tenant and m.user_id=actor and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 if normalized is null or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(normalized)>254 then raise exception 'Invalid email';end if;
 if p_role not in ('member','accountant','viewer','client') then raise exception 'Invalid role';end if;
 if p_role='client' and not exists(select 1 from lnk_business_live.workspace_projects p where p.tenant_id=p_tenant and p.id=p_project) then raise exception 'Invalid project';end if;
 insert into lnk_business_live.workspace_invites(tenant_id,project_id,email,role,created_by) values(p_tenant,p_project,normalized,p_role,actor) returning id into new_id;
 return new_id;
end $function$
;


CREATE OR REPLACE FUNCTION public.lnk_live_portal_customer_live(p_tenant uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT b.stripe_customer_id FROM lnk_business_live.billing_accounts b
WHERE b.tenant_id=p_tenant AND b.livemode=true AND b.stripe_customer_id IS NOT NULL
AND EXISTS (SELECT 1 FROM lnk_business_live.memberships m JOIN auth.users u ON u.id=m.user_id WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.role='owner' AND u.email_confirmed_at IS NOT NULL); $$;
REVOKE ALL ON FUNCTION public.lnk_live_portal_customer_live(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lnk_live_portal_customer_live(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION lnk_business_live.portal_customer_live(p_tenant uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT b.stripe_customer_id FROM lnk_business_live.billing_accounts b WHERE b.tenant_id=p_tenant AND b.livemode=true AND b.stripe_customer_id IS NOT NULL AND EXISTS (SELECT 1 FROM lnk_business_live.memberships m JOIN auth.users u ON u.id=m.user_id WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.role='owner' AND u.email_confirmed_at IS NOT NULL); $$;
REVOKE ALL ON FUNCTION lnk_business_live.portal_customer_live(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lnk_business_live.portal_customer_live(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.lnk_live_portal_customer_live(p_tenant uuid)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $$ SELECT lnk_business_live.portal_customer_live(p_tenant); $$;
REVOKE ALL ON FUNCTION public.lnk_live_portal_customer_live(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lnk_live_portal_customer_live(uuid) TO authenticated;
COMMIT;
