begin;
alter function public.lnk_create_workspace_staging(text,text) set schema lnk_core;
revoke all on function lnk_core.lnk_create_workspace_staging(text,text) from public,anon,authenticated;
grant execute on function lnk_core.lnk_create_workspace_staging(text,text) to authenticated;
create function public.lnk_create_workspace_staging(p_legal_name text,p_country_code text)
returns table(tenant_id uuid,trial_started_at timestamptz,trial_expires_at timestamptz)
language sql security invoker set search_path='' as $$
select * from lnk_core.lnk_create_workspace_staging(p_legal_name,p_country_code);
$$;
revoke all on function public.lnk_create_workspace_staging(text,text) from public,anon,authenticated;
grant execute on function public.lnk_create_workspace_staging(text,text) to authenticated;
commit;