create function public.lnk_live_einvoice_history(p_tenant uuid,p_id uuid,p_before integer default null)
returns table(revision integer,action text,recorded_at timestamptz,document_sha256 text)
language sql stable security invoker set search_path to '' as $$
 select a.revision,a.action,a.recorded_at,a.document_sha256 from lnk_business_live.einvoice_draft_audit a
 where a.tenant_id=p_tenant and a.draft_id=p_id and (p_before is null or a.revision<p_before)
 order by a.revision desc limit 51
$$;
revoke all on function public.lnk_live_einvoice_history(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.lnk_live_einvoice_history(uuid,uuid,integer) to authenticated;
