
create table if not exists lnk_core.workspace_projects (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_core.tenants(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 1 and 160),
 status text not null default 'planned' check (status in ('planned','active','done','blocked')),
 due_date date, created_by uuid not null default auth.uid() references auth.users(id), created_at timestamptz not null default now(),
 unique(tenant_id,id)
);
create table if not exists lnk_core.workspace_records (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_core.tenants(id) on delete cascade,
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
 foreign key(tenant_id,project_id) references lnk_core.workspace_projects(tenant_id,id),
 check((kind='task' and project_id is not null) or kind<>'task'),
 check(kind in ('lead','invoice_draft') or amount_cents=0)
);
create table if not exists lnk_core.workspace_invites (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references lnk_core.tenants(id) on delete cascade,
 project_id uuid, email text not null check(char_length(email) between 3 and 254 and email=lower(btrim(email))),
 role text not null check(role in ('member','accountant','viewer','client')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 expires_at timestamptz not null default(now()+interval '7 days'), accepted_at timestamptz, revoked_at timestamptz,
 foreign key(tenant_id,project_id) references lnk_core.workspace_projects(tenant_id,id),
 check((role='client' and project_id is not null) or (role<>'client' and project_id is null))
);
create table if not exists lnk_core.workspace_client_access (
 tenant_id uuid not null, project_id uuid not null, user_id uuid not null references auth.users(id),
 created_at timestamptz not null default now(), primary key(tenant_id,project_id,user_id),
 foreign key(tenant_id,project_id) references lnk_core.workspace_projects(tenant_id,id) on delete cascade
);
create index if not exists workspace_projects_tenant_idx on lnk_core.workspace_projects(tenant_id,created_at desc);
create index if not exists workspace_records_tenant_kind_idx on lnk_core.workspace_records(tenant_id,kind,created_at desc);
create index if not exists workspace_invites_address_idx on lnk_core.workspace_invites(email,expires_at);
create index if not exists workspace_client_access_user_idx on lnk_core.workspace_client_access(user_id,tenant_id);
alter table lnk_core.workspace_projects enable row level security;
alter table lnk_core.workspace_records enable row level security;
alter table lnk_core.workspace_invites enable row level security;
alter table lnk_core.workspace_client_access enable row level security;
revoke all on lnk_core.workspace_projects,lnk_core.workspace_records,lnk_core.workspace_invites,lnk_core.workspace_client_access from public,anon,authenticated;
grant select,insert,update on lnk_core.workspace_projects,lnk_core.workspace_records to authenticated;
grant select on lnk_core.workspace_client_access to authenticated;
create or replace function lnk_core.workspace_role(p_tenant uuid) returns text language sql stable set search_path='' as $f$
 select m.role from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=(select auth.uid())
$f$;
revoke all on function lnk_core.workspace_role(uuid) from public,anon;
grant execute on function lnk_core.workspace_role(uuid) to authenticated;
create policy ws_client_self on lnk_core.workspace_client_access for select to authenticated using(user_id=(select auth.uid()));
create policy ws_projects_read on lnk_core.workspace_projects for select to authenticated using(
 lnk_core.workspace_role(tenant_id) is not null or exists(select 1 from lnk_core.workspace_client_access a where a.tenant_id=workspace_projects.tenant_id and a.project_id=workspace_projects.id and a.user_id=(select auth.uid()))
);
create policy ws_projects_insert on lnk_core.workspace_projects for insert to authenticated with check(
 lnk_core.workspace_role(tenant_id) in ('owner','admin','member') and created_by=(select auth.uid())
);
create policy ws_projects_update on lnk_core.workspace_projects for update to authenticated using(
 lnk_core.workspace_role(tenant_id) in ('owner','admin','member')
) with check(lnk_core.workspace_role(tenant_id) in ('owner','admin','member'));
create policy ws_records_read on lnk_core.workspace_records for select to authenticated using(
 case when kind='invoice_draft' then lnk_core.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_core.workspace_role(tenant_id) in ('owner','admin','member','accountant','viewer') end
);
create policy ws_records_insert on lnk_core.workspace_records for insert to authenticated with check(
 created_by=(select auth.uid()) and
 case when kind='invoice_draft' then lnk_core.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_core.workspace_role(tenant_id) in ('owner','admin','member') end
);
create policy ws_records_update on lnk_core.workspace_records for update to authenticated using(
 case when kind='invoice_draft' then lnk_core.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_core.workspace_role(tenant_id) in ('owner','admin','member') end
) with check(case when kind='invoice_draft' then lnk_core.workspace_role(tenant_id) in ('owner','admin','accountant') else lnk_core.workspace_role(tenant_id) in ('owner','admin','member') end);
-- Limit mutable columns, never permit reassigning tenant or author.
revoke update on lnk_core.workspace_projects,lnk_core.workspace_records from authenticated;
grant update(title,status,due_date) on lnk_core.workspace_projects to authenticated;
grant update(title,state,amount_cents) on lnk_core.workspace_records to authenticated;
create or replace function public.lnk_ws_projects(p_tenant uuid) returns setof lnk_core.workspace_projects language sql stable set search_path='' as $f$
 select * from lnk_core.workspace_projects where tenant_id=p_tenant order by created_at desc limit 200
$f$;
create or replace function public.lnk_ws_records(p_tenant uuid) returns setof lnk_core.workspace_records language sql stable set search_path='' as $f$
 select * from lnk_core.workspace_records where tenant_id=p_tenant order by created_at desc limit 300
$f$;
create or replace function public.lnk_ws_create_project(p_tenant uuid,p_title text,p_due date default null) returns uuid language sql set search_path='' as $f$
 insert into lnk_core.workspace_projects(tenant_id,title,due_date) values(p_tenant,btrim(p_title),p_due) returning id
$f$;
create or replace function public.lnk_ws_create_record(p_tenant uuid,p_kind text,p_title text,p_state text,p_amount bigint default 0,p_project uuid default null) returns uuid language sql set search_path='' as $f$
 insert into lnk_core.workspace_records(tenant_id,kind,title,state,amount_cents,project_id) values(p_tenant,p_kind,btrim(p_title),p_state,p_amount,p_project) returning id
$f$;
create or replace function public.lnk_ws_update_project(p_id uuid,p_state text) returns uuid language sql set search_path='' as $f$
 update lnk_core.workspace_projects set status=p_state where id=p_id returning id
$f$;
create or replace function public.lnk_ws_update_record(p_id uuid,p_state text) returns uuid language sql set search_path='' as $f$
 update lnk_core.workspace_records set state=p_state where id=p_id returning id
$f$;
-- Private definer routines: exact verified-email matching, only owner grants access, no anonymous execution.
create or replace function lnk_core.ws_invite(p_tenant uuid,p_email text,p_role text,p_project uuid default null) returns uuid language plpgsql security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); new_id uuid; normalized text:=lower(btrim(p_email));
begin
 if actor is null or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) or not exists(select 1 from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=actor and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 if normalized is null or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(normalized)>254 then raise exception 'Invalid email';end if;
 if p_role not in ('member','accountant','viewer','client') then raise exception 'Invalid role';end if;
 if p_role='client' and not exists(select 1 from lnk_core.workspace_projects p where p.tenant_id=p_tenant and p.id=p_project) then raise exception 'Invalid project';end if;
 insert into lnk_core.workspace_invites(tenant_id,project_id,email,role,created_by) values(p_tenant,p_project,normalized,p_role,actor) returning id into new_id;
 return new_id;
end $f$;
create or replace function lnk_core.ws_my_invites() returns table(id uuid,tenant_id uuid,legal_name text,project_id uuid,role text,expires_at timestamptz) language sql stable security definer set search_path='' as $f$
 select i.id,i.tenant_id,t.legal_name,i.project_id,i.role,i.expires_at from lnk_core.workspace_invites i join lnk_core.tenants t on t.id=i.tenant_id join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null and lower(u.email)=i.email
 where i.revoked_at is null and i.accepted_at is null and i.expires_at>now() order by i.created_at desc limit 100
$f$;
create or replace function lnk_core.ws_accept(p_invite uuid) returns uuid language plpgsql security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); inv lnk_core.workspace_invites%rowtype;
begin
 select i.* into inv from lnk_core.workspace_invites i join auth.users u on u.id=actor and u.email_confirmed_at is not null and lower(u.email)=i.email where i.id=p_invite and i.revoked_at is null and i.accepted_at is null and i.expires_at>now() for update of i;
 if not found then raise exception 'Invite unavailable' using errcode='42501';end if;
 if inv.role='client' then insert into lnk_core.workspace_client_access(tenant_id,project_id,user_id) values(inv.tenant_id,inv.project_id,actor) on conflict do nothing;
 else insert into lnk_core.memberships(tenant_id,user_id,role) values(inv.tenant_id,actor,inv.role) on conflict do nothing; end if;
 update lnk_core.workspace_invites set accepted_at=now() where id=inv.id;
 return inv.tenant_id;
end $f$;
create or replace function lnk_core.ws_owner_invites(p_tenant uuid) returns table(id uuid,email text,role text,project_id uuid,expires_at timestamptz,accepted_at timestamptz,revoked_at timestamptz) language sql stable security definer set search_path='' as $f$
 select i.id,i.email,i.role,i.project_id,i.expires_at,i.accepted_at,i.revoked_at from lnk_core.workspace_invites i where i.tenant_id=p_tenant and exists(select 1 from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') order by i.created_at desc limit 100
$f$;
create or replace function lnk_core.ws_revoke_invite(p_invite uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 update lnk_core.workspace_invites i set revoked_at=now() where i.id=p_invite and i.accepted_at is null and i.revoked_at is null and exists(select 1 from lnk_core.memberships m where m.tenant_id=i.tenant_id and m.user_id=auth.uid() and m.role='owner');return found;
end $f$;
create or replace function lnk_core.ws_members(p_tenant uuid) returns table(user_id uuid,role text,email text) language sql stable security definer set search_path='' as $f$
 select m.user_id,m.role,u.email::text from lnk_core.memberships m join auth.users u on u.id=m.user_id where m.tenant_id=p_tenant and exists(select 1 from lnk_core.memberships o where o.tenant_id=p_tenant and o.user_id=auth.uid() and o.role='owner') order by m.created_at limit 100
$f$;
create or replace function lnk_core.ws_remove_member(p_tenant uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 if not exists(select 1 from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 delete from lnk_core.memberships where tenant_id=p_tenant and user_id=p_user and role<>'owner';return found;
end $f$;
create or replace function lnk_core.ws_client_projects() returns table(tenant_id uuid,project_id uuid,title text,status text,due_date date) language sql stable set search_path='' as $f$
 select p.tenant_id,p.id,p.title,p.status,p.due_date from lnk_core.workspace_projects p join lnk_core.workspace_client_access a on a.tenant_id=p.tenant_id and a.project_id=p.id where a.user_id=(select auth.uid()) limit 100
$f$;
create or replace function lnk_core.ws_client_members(p_tenant uuid) returns table(project_id uuid,user_id uuid,email text) language sql stable security definer set search_path='' as $f$
 select a.project_id,a.user_id,u.email::text from lnk_core.workspace_client_access a join auth.users u on u.id=a.user_id where a.tenant_id=p_tenant and exists(select 1 from lnk_core.memberships o where o.tenant_id=p_tenant and o.user_id=auth.uid() and o.role='owner') limit 100
$f$;
create or replace function lnk_core.ws_remove_client(p_tenant uuid,p_project uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $f$
begin
 if not exists(select 1 from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 delete from lnk_core.workspace_client_access where tenant_id=p_tenant and project_id=p_project and user_id=p_user;return found;
end $f$;
create or replace function public.lnk_ws_invite(p_tenant uuid,p_email text,p_role text,p_project uuid default null) returns uuid language sql set search_path='' as $f$ select lnk_core.ws_invite(p_tenant,p_email,p_role,p_project); $f$;
revoke all on function lnk_core.ws_invite(uuid,text,text,uuid),public.lnk_ws_invite(uuid,text,text,uuid) from public,anon;
grant execute on function lnk_core.ws_invite(uuid,text,text,uuid),public.lnk_ws_invite(uuid,text,text,uuid) to authenticated;
create or replace function public.lnk_ws_my_invites() returns table(id uuid,tenant_id uuid,legal_name text,project_id uuid,role text,expires_at timestamptz) language sql set search_path='' as $f$ select * from lnk_core.ws_my_invites(); $f$;
revoke all on function lnk_core.ws_my_invites(),public.lnk_ws_my_invites() from public,anon;
grant execute on function lnk_core.ws_my_invites(),public.lnk_ws_my_invites() to authenticated;
create or replace function public.lnk_ws_accept(p_invite uuid) returns uuid language sql set search_path='' as $f$ select lnk_core.ws_accept(p_invite); $f$;
revoke all on function lnk_core.ws_accept(uuid),public.lnk_ws_accept(uuid) from public,anon;
grant execute on function lnk_core.ws_accept(uuid),public.lnk_ws_accept(uuid) to authenticated;
create or replace function public.lnk_ws_owner_invites(p_tenant uuid) returns table(id uuid,email text,role text,project_id uuid,expires_at timestamptz,accepted_at timestamptz,revoked_at timestamptz) language sql set search_path='' as $f$ select * from lnk_core.ws_owner_invites(p_tenant); $f$;
revoke all on function lnk_core.ws_owner_invites(uuid),public.lnk_ws_owner_invites(uuid) from public,anon;
grant execute on function lnk_core.ws_owner_invites(uuid),public.lnk_ws_owner_invites(uuid) to authenticated;
create or replace function public.lnk_ws_revoke_invite(p_invite uuid) returns boolean language sql set search_path='' as $f$ select lnk_core.ws_revoke_invite(p_invite); $f$;
revoke all on function lnk_core.ws_revoke_invite(uuid),public.lnk_ws_revoke_invite(uuid) from public,anon;
grant execute on function lnk_core.ws_revoke_invite(uuid),public.lnk_ws_revoke_invite(uuid) to authenticated;
create or replace function public.lnk_ws_members(p_tenant uuid) returns table(user_id uuid,role text,email text) language sql set search_path='' as $f$ select * from lnk_core.ws_members(p_tenant); $f$;
revoke all on function lnk_core.ws_members(uuid),public.lnk_ws_members(uuid) from public,anon;
grant execute on function lnk_core.ws_members(uuid),public.lnk_ws_members(uuid) to authenticated;
create or replace function public.lnk_ws_remove_member(p_tenant uuid,p_user uuid) returns boolean language sql set search_path='' as $f$ select lnk_core.ws_remove_member(p_tenant,p_user); $f$;
revoke all on function lnk_core.ws_remove_member(uuid,uuid),public.lnk_ws_remove_member(uuid,uuid) from public,anon;
grant execute on function lnk_core.ws_remove_member(uuid,uuid),public.lnk_ws_remove_member(uuid,uuid) to authenticated;
create or replace function public.lnk_ws_client_projects() returns table(tenant_id uuid,project_id uuid,title text,status text,due_date date) language sql set search_path='' as $f$ select * from lnk_core.ws_client_projects(); $f$;
revoke all on function lnk_core.ws_client_projects(),public.lnk_ws_client_projects() from public,anon;
grant execute on function lnk_core.ws_client_projects(),public.lnk_ws_client_projects() to authenticated;
create or replace function public.lnk_ws_client_members(p_tenant uuid) returns table(project_id uuid,user_id uuid,email text) language sql set search_path='' as $f$ select * from lnk_core.ws_client_members(p_tenant); $f$;
revoke all on function lnk_core.ws_client_members(uuid),public.lnk_ws_client_members(uuid) from public,anon;
grant execute on function lnk_core.ws_client_members(uuid),public.lnk_ws_client_members(uuid) to authenticated;
create or replace function public.lnk_ws_remove_client(p_tenant uuid,p_project uuid,p_user uuid) returns boolean language sql set search_path='' as $f$ select lnk_core.ws_remove_client(p_tenant,p_project,p_user); $f$;
revoke all on function lnk_core.ws_remove_client(uuid,uuid,uuid),public.lnk_ws_remove_client(uuid,uuid,uuid) from public,anon;
grant execute on function lnk_core.ws_remove_client(uuid,uuid,uuid),public.lnk_ws_remove_client(uuid,uuid,uuid) to authenticated;
revoke all on function public.lnk_ws_projects(uuid) from public,anon;
grant execute on function public.lnk_ws_projects(uuid) to authenticated;
revoke all on function public.lnk_ws_records(uuid) from public,anon;
grant execute on function public.lnk_ws_records(uuid) to authenticated;
revoke all on function public.lnk_ws_create_project(uuid,text,date) from public,anon;
grant execute on function public.lnk_ws_create_project(uuid,text,date) to authenticated;
revoke all on function public.lnk_ws_create_record(uuid,text,text,text,bigint,uuid) from public,anon;
grant execute on function public.lnk_ws_create_record(uuid,text,text,text,bigint,uuid) to authenticated;
revoke all on function public.lnk_ws_update_project(uuid,text) from public,anon;
grant execute on function public.lnk_ws_update_project(uuid,text) to authenticated;
revoke all on function public.lnk_ws_update_record(uuid,text) from public,anon;
grant execute on function public.lnk_ws_update_record(uuid,text) to authenticated;
