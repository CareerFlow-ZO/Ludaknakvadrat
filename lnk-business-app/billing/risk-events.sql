create table lnk_business_live.billing_risk_events (
 event_id text not null check(event_id ~ '^evt_[[:alnum:]]+$'),
 subscription_id text not null check(subscription_id ~ '^sub_[[:alnum:]]+$'),
 tenant_id uuid not null references lnk_business_live.tenants(id) on delete restrict,
 event_type text not null check(event_type in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created')),
 stripe_created_at timestamptz not null,
 charge_id text not null check(charge_id ~ '^ch_[[:alnum:]]+$'),
 recorded_at timestamptz not null default now(),
 review_status text not null default 'pending' check(review_status in ('pending','reviewed')),
 primary key(event_id,subscription_id)
);
alter table lnk_business_live.billing_risk_events enable row level security;
revoke all on lnk_business_live.billing_risk_events from public,anon,authenticated;
grant select,insert,update on lnk_business_live.billing_risk_events to service_role;
create index billing_risk_events_pending_idx on lnk_business_live.billing_risk_events(review_status,stripe_created_at);
create function public.lnk_live_record_billing_risk(p_event_id text,p_event_type text,p_created_at timestamptz,p_charge_id text,p_pairs jsonb)
returns integer language plpgsql security invoker set search_path to '' as $$
declare n integer;
begin
 if p_event_id !~ '^evt_[[:alnum:]]+$' or p_charge_id !~ '^ch_[[:alnum:]]+$' or p_event_type not in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created') or jsonb_typeof(p_pairs) is distinct from 'array' or jsonb_array_length(p_pairs)>1000 then raise exception 'Invalid risk event';end if;
 insert into lnk_business_live.billing_risk_events(event_id,subscription_id,tenant_id,event_type,stripe_created_at,charge_id)
 select p_event_id,b.stripe_subscription_id,b.tenant_id,p_event_type,p_created_at,p_charge_id
 from lnk_business_live.billing_accounts b join jsonb_to_recordset(p_pairs) as p(customer text,subscription text)
 on p.customer=b.stripe_customer_id and p.subscription=b.stripe_subscription_id
 where b.livemode is true
 on conflict(event_id,subscription_id) do nothing;
 get diagnostics n = row_count;
 return n;
end;
$$;
revoke all on function public.lnk_live_record_billing_risk(text,text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.lnk_live_record_billing_risk(text,text,timestamptz,text,jsonb) to service_role;

create or replace function public.lnk_live_record_billing_risk(p_event_id text,p_event_type text,p_created_at timestamptz,p_charge_id text,p_pairs jsonb)
returns integer language plpgsql security invoker set search_path to '' as $$
declare n integer;
begin
 if p_event_id !~ '^evt_[[:alnum:]]+$' or p_charge_id !~ '^ch_[[:alnum:]]+$' or p_event_type not in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created') or jsonb_typeof(p_pairs) is distinct from 'array' or jsonb_array_length(p_pairs)>1000 then raise exception 'Invalid risk event';end if;
 insert into lnk_business_live.billing_risk_events(event_id,subscription_id,tenant_id,event_type,stripe_created_at,charge_id)
 select p_event_id,p.subscription,b.tenant_id,p_event_type,p_created_at,p_charge_id
 from lnk_business_live.billing_accounts b join jsonb_to_recordset(p_pairs) as p(customer text,subscription text)
 on p.customer=b.stripe_customer_id and p.subscription ~ '^sub_[[:alnum:]]+$'
 where b.livemode is true
 on conflict(event_id,subscription_id) do nothing;
 get diagnostics n = row_count;
 return n;
end;
$$;
