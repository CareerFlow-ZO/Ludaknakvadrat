-- STAGING ONLY — do not run against existing shared/production databases.
-- New isolated schema, no legacy object changes. Apply only to disposable staging.
begin;
create schema lnk_core;
revoke all on schema lnk_core from public,anon,authenticated;
grant usage on schema lnk_core to authenticated;
create table lnk_core.tenants (
 id uuid primary key default gen_random_uuid(),
 legal_name text not null check(char_length(btrim(legal_name)) between 1 and 200),
 country_code text not null check(country_code in ('AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE')),
 created_at timestamptz not null default now()
);
create table lnk_core.memberships (
 tenant_id uuid not null references lnk_core.tenants(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 role text not null check(role in ('owner','admin','member','accountant','viewer')),
 created_at timestamptz not null default now(),
 primary key(tenant_id,user_id)
);
create index memberships_user_idx on lnk_core.memberships(user_id,tenant_id);
create table lnk_core.trials (
 tenant_id uuid primary key references lnk_core.tenants(id) on delete restrict,
 activated_by uuid unique not null references auth.users(id) on delete restrict,
 started_at timestamptz not null,
 expires_at timestamptz not null check(extract(epoch from (expires_at-started_at))=1209600)
);
alter table lnk_core.tenants enable row level security;
alter table lnk_core.memberships enable row level security;
alter table lnk_core.trials enable row level security;
revoke all on all tables in schema lnk_core from public,anon,authenticated;
grant select on lnk_core.tenants,lnk_core.memberships,lnk_core.trials to authenticated;
create policy membership_self_read on lnk_core.memberships for select to authenticated
 using (user_id=(select auth.uid()));
create policy tenant_member_read on lnk_core.tenants for select to authenticated
 using (exists(select 1 from lnk_core.memberships m where m.tenant_id=id and m.user_id=(select auth.uid())));
create policy trial_member_read on lnk_core.trials for select to authenticated
 using (exists(select 1 from lnk_core.memberships m where m.tenant_id=trials.tenant_id and m.user_id=(select auth.uid())));
-- Restricted definer: caller is verified directly from auth.users; no supplied actor or role.
-- All relation names qualified. The function creates only a tenant owned by the caller.
create function public.lnk_create_workspace_staging(p_legal_name text,p_country_code text)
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
 insert into lnk_core.tenants(legal_name,country_code) values(btrim(p_legal_name),upper(p_country_code)) returning id into new_id;
 insert into lnk_core.memberships(tenant_id,user_id,role) values(new_id,actor,'owner');
 if not exists(select 1 from lnk_core.trials t where t.activated_by=actor) then
   ts := clock_timestamp();
   insert into lnk_core.trials(tenant_id,activated_by,started_at,expires_at) values(new_id,actor,ts,ts+interval '336 hours');
 end if;
 return query select new_id,ts,case when ts is null then null else ts+interval '336 hours' end;
end $$;
revoke all on function public.lnk_create_workspace_staging(text,text) from public,anon,authenticated;
grant execute on function public.lnk_create_workspace_staging(text,text) to authenticated;
-- Clients have no direct write rights. Business tables, subscriptions, invitations,
-- owner transfer and paid-feature write gates are intentionally not yet migrated.
commit;
