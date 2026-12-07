begin;
create or replace function public.lnk_list_my_workspaces_staging()
returns table(tenant_id uuid,legal_name text,country_code text,member_role text,trial_started_at timestamptz,trial_expires_at timestamptz,trial_status text,days_remaining integer)
language sql stable security invoker set search_path='' as $$
 select t.id,t.legal_name,t.country_code,m.role,tr.started_at,tr.expires_at,
 case when tr.tenant_id is null then 'not_eligible' when tr.expires_at>now() then 'trial' else 'expired' end,
 case when tr.expires_at>now() then least(14,ceil(extract(epoch from (tr.expires_at-now()))/86400)::integer) else 0 end
 from lnk_core.memberships m join lnk_core.tenants t on t.id=m.tenant_id
 left join lnk_core.trials tr on tr.tenant_id=t.id
 where m.user_id=(select auth.uid()) order by t.created_at,t.id;
$$;
revoke all on function public.lnk_list_my_workspaces_staging() from public,anon,authenticated;
grant execute on function public.lnk_list_my_workspaces_staging() to authenticated;
commit;