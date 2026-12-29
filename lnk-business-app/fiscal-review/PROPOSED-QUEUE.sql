-- PROPOSAL ONLY. Not applied to any database. Test on isolated PostgreSQL first.
-- One durable review record per live Stripe invoice, unrelated to fiscal invoice numbering.
begin;
create table lnk_business_live.stripe_fiscal_review (
 invoice_id text primary key check(invoice_id ~ '^in_[[:alnum:]]+$'),
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete restrict,
 customer_id text not null check(customer_id ~ '^cus_[[:alnum:]]+$'),
 subscription_id text not null check(subscription_id ~ '^sub_[[:alnum:]]+$'),
 amount_cents bigint not null check(amount_cents > 0 and amount_cents <= 9007199254740991),
 evidence_hash text not null check(evidence_hash ~ '^[a-f0-9]{64}$'),
 currency text not null default 'eur' check(currency='eur'),
 state text not null default 'review_required' check(state in ('review_required','conflict')),
 created_at timestamptz not null default now(),
 conflict_at timestamptz
);
alter table lnk_business_live.stripe_fiscal_review enable row level security;
revoke all on lnk_business_live.stripe_fiscal_review from public,anon,authenticated,service_role;
grant select,insert on lnk_business_live.stripe_fiscal_review to service_role;
grant update(state,conflict_at) on lnk_business_live.stripe_fiscal_review to service_role;
create function public.lnk_live_reserve_stripe_fiscal_review(p_invoice_id text,p_tenant_id uuid,p_customer_id text,p_subscription_id text,p_amount_cents bigint,p_evidence_hash text)
returns text language plpgsql security invoker set search_path to '' as $$
declare r lnk_business_live.stripe_fiscal_review%rowtype; n integer;
begin
 if not exists(select 1 from lnk_business_live.billing_accounts b where b.tenant_id=p_tenant_id and b.stripe_customer_id=p_customer_id and b.stripe_subscription_id=p_subscription_id and b.livemode is true) then
  raise exception 'Live billing mapping mismatch';
 end if;
 insert into lnk_business_live.stripe_fiscal_review(invoice_id,tenant_id,customer_id,subscription_id,amount_cents,evidence_hash)
 values(p_invoice_id,p_tenant_id,p_customer_id,p_subscription_id,p_amount_cents,p_evidence_hash)
 on conflict(invoice_id) do nothing;
 get diagnostics n = row_count;
 if n=1 then return 'queued'; end if;
 select * into strict r from lnk_business_live.stripe_fiscal_review where invoice_id=p_invoice_id for update;
 if r.state='conflict' then return 'conflict'; end if;
 if r.tenant_id=p_tenant_id and r.customer_id=p_customer_id and r.subscription_id=p_subscription_id and r.amount_cents=p_amount_cents and r.evidence_hash=p_evidence_hash then return 'duplicate'; end if;
 update lnk_business_live.stripe_fiscal_review set state='conflict',conflict_at=now() where invoice_id=p_invoice_id;
 return 'conflict';
end;
$$;
revoke all on function public.lnk_live_reserve_stripe_fiscal_review(text,uuid,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.lnk_live_reserve_stripe_fiscal_review(text,uuid,text,text,bigint,text) to service_role;
commit;
