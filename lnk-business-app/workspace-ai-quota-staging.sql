create table lnk_core.workspace_ai_usage (
 id bigint generated always as identity primary key,
 actor uuid not null references auth.users(id) on delete cascade,
 tenant_id uuid not null references lnk_core.tenants(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table lnk_core.workspace_ai_usage enable row level security;
revoke all on lnk_core.workspace_ai_usage from public,anon,authenticated;
create index on lnk_core.workspace_ai_usage(created_at);
create index on lnk_core.workspace_ai_usage(actor,created_at);
create function lnk_core.ws_ai_reserve(p_tenant uuid) returns boolean language plpgsql security definer set search_path='' as $f$
declare actor_id uuid:=auth.uid(); day_start timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if actor_id is null or not exists(select 1 from auth.users where id=actor_id and email_confirmed_at is not null) or not exists(select 1 from lnk_core.memberships where tenant_id=p_tenant and user_id=actor_id and role in ('owner','admin','member','accountant')) then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(1967881202);
 if (select count(*) from lnk_core.workspace_ai_usage where created_at>=day_start)>=20 or (select count(*) from lnk_core.workspace_ai_usage where actor=actor_id and created_at>=day_start)>=5 then return false;end if;
 insert into lnk_core.workspace_ai_usage(actor,tenant_id) values(actor_id,p_tenant);
 return true;
end;$f$;
revoke all on function lnk_core.ws_ai_reserve(uuid) from public,anon;
grant execute on function lnk_core.ws_ai_reserve(uuid) to authenticated;
create function public.lnk_ws_ai_reserve(p_tenant uuid) returns boolean language sql set search_path='' as $f$ select lnk_core.ws_ai_reserve(p_tenant);$f$;
revoke all on function public.lnk_ws_ai_reserve(uuid) from public,anon;
grant execute on function public.lnk_ws_ai_reserve(uuid) to authenticated;