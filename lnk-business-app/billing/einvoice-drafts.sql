-- Structured draft documents only. Official issuance and transmission are separate operations.
create table lnk_business_live.einvoice_drafts (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete restrict,
 created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
 document jsonb not null check (jsonb_typeof(document)='object' and octet_length(document::text)<=65536 and coalesce(document->>'version','')='1' and coalesce(document->>'currency','')='EUR' and case when jsonb_typeof(document->'lines')='array' then jsonb_array_length(document->'lines') between 1 and 100 else false end),
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index einvoice_drafts_tenant_updated_idx on lnk_business_live.einvoice_drafts(tenant_id,updated_at desc,id);
alter table lnk_business_live.einvoice_drafts enable row level security;
revoke all on lnk_business_live.einvoice_drafts from public,anon,authenticated;
grant select on lnk_business_live.einvoice_drafts to authenticated;
grant insert (tenant_id,document) on lnk_business_live.einvoice_drafts to authenticated;
grant update (document,revision,updated_at) on lnk_business_live.einvoice_drafts to authenticated;
create policy einvoice_drafts_read on lnk_business_live.einvoice_drafts for select to authenticated using (lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant'));
create policy einvoice_drafts_write on lnk_business_live.einvoice_drafts for insert to authenticated with check (created_by=(select auth.uid()) and lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') and lnk_business_live.ws_can_write(tenant_id));
create policy einvoice_drafts_update on lnk_business_live.einvoice_drafts for update to authenticated using (lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') and lnk_business_live.ws_can_write(tenant_id)) with check (lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant') and lnk_business_live.ws_can_write(tenant_id));
create function public.lnk_live_einvoice_list(p_tenant uuid,p_offset integer default 0)
 returns setof lnk_business_live.einvoice_drafts language sql stable security invoker set search_path to '' as $$
 select * from lnk_business_live.einvoice_drafts where tenant_id=p_tenant order by updated_at desc,id limit 100 offset greatest(0,least(p_offset,100000));
 $$;
create function public.lnk_live_einvoice_get(p_tenant uuid,p_id uuid)
 returns setof lnk_business_live.einvoice_drafts language sql stable security invoker set search_path to '' as $$
 select * from lnk_business_live.einvoice_drafts where tenant_id=p_tenant and id=p_id;
 $$;
create function public.lnk_live_einvoice_save(p_tenant uuid,p_document jsonb,p_id uuid default null,p_revision integer default null)
 returns setof lnk_business_live.einvoice_drafts language plpgsql security invoker set search_path to '' as $$
 begin
 if p_id is null and p_revision is null then
 return query insert into lnk_business_live.einvoice_drafts(tenant_id,document) values(p_tenant,p_document) returning *;
 elsif p_id is not null and p_revision is not null then
 return query update lnk_business_live.einvoice_drafts set document=p_document,revision=revision+1,updated_at=clock_timestamp() where id=p_id and tenant_id=p_tenant and revision=p_revision returning *;
 if not found then raise exception 'Draft unavailable or changed' using errcode='40001'; end if;
 else raise exception 'Invalid draft request' using errcode='22023';end if;
 end;$$;
revoke all on function public.lnk_live_einvoice_list(uuid,integer),public.lnk_live_einvoice_get(uuid,uuid),public.lnk_live_einvoice_save(uuid,jsonb,uuid,integer) from public,anon,authenticated;
grant execute on function public.lnk_live_einvoice_list(uuid,integer),public.lnk_live_einvoice_get(uuid,uuid),public.lnk_live_einvoice_save(uuid,jsonb,uuid,integer) to authenticated;
