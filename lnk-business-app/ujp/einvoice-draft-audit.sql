-- Metadata-only append audit: no duplicate customer or invoice contents.
create table lnk_business_live.einvoice_draft_audit (
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete restrict,
 draft_id uuid not null references lnk_business_live.einvoice_drafts(id) on delete restrict,
 revision integer not null check (revision>0),
 action text not null check (action in ('created','updated','baseline')),
 actor_id uuid,
 recorded_at timestamptz not null default clock_timestamp(),
 document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
 primary key(draft_id,revision)
);
create index einvoice_draft_audit_tenant_idx on lnk_business_live.einvoice_draft_audit(tenant_id,draft_id,revision desc);
alter table lnk_business_live.einvoice_draft_audit enable row level security;
revoke all on lnk_business_live.einvoice_draft_audit from public,anon,authenticated;
grant select on lnk_business_live.einvoice_draft_audit to authenticated;
create policy einvoice_draft_audit_read on lnk_business_live.einvoice_draft_audit for select to authenticated using (lnk_business_live.workspace_role(tenant_id) in ('owner','admin','accountant'));
-- Trigger-only privileged writer. No callable API; scope is limited to NEW row already authorized by draft RLS.
create function lnk_business_live.capture_einvoice_draft_audit() returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if TG_OP='UPDATE' then
  if new.id<>old.id or new.tenant_id<>old.tenant_id or new.created_by<>old.created_by or new.created_at<>old.created_at or new.revision<>old.revision+1 then
    raise exception 'Invalid draft revision or immutable identity' using errcode='23514';
  end if;
 elsif new.revision<>1 then raise exception 'Invalid initial draft revision' using errcode='23514';
 end if;
 insert into lnk_business_live.einvoice_draft_audit(tenant_id,draft_id,revision,action,actor_id,document_sha256)
 values(new.tenant_id,new.id,new.revision,case when TG_OP='INSERT' then 'created' else 'updated' end,auth.uid(),pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(new.document::text,'UTF8')),'hex'));
 return new;
end;$$;
revoke all on function lnk_business_live.capture_einvoice_draft_audit() from public,anon,authenticated;
-- Existing rows, if any, get a current baseline; past versions cannot be recovered.
lock table lnk_business_live.einvoice_drafts in share row exclusive mode;
insert into lnk_business_live.einvoice_draft_audit(tenant_id,draft_id,revision,action,actor_id,document_sha256)
select tenant_id,id,revision,'baseline',null,pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(document::text,'UTF8')),'hex') from lnk_business_live.einvoice_drafts;
create trigger einvoice_draft_capture_audit after insert or update on lnk_business_live.einvoice_drafts for each row execute function lnk_business_live.capture_einvoice_draft_audit();
