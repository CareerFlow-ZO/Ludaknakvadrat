begin;
alter table lnk_core.billing_accounts add column last_event_created_at timestamptz;
create function public.lnk_apply_subscription_event_staging(
 p_event_id text,p_event_type text,p_event_created_at timestamptz,p_customer_id text,p_subscription_id text,
 p_plan_code text,p_billing_interval text,p_status text,p_period_end timestamptz)
returns text language plpgsql security invoker set search_path='' as $$
declare b lnk_core.billing_accounts%rowtype; inserted text;
begin
 if current_user<>'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 if p_event_created_at is null or p_event_type not like 'customer.subscription.%' or p_subscription_id is null then
 raise exception 'Unsupported billing event' using errcode='22023'; end if;
 select * into b from lnk_core.billing_accounts where stripe_customer_id=p_customer_id for update;
 if not found then return 'unmapped_customer'; end if;
 if b.stripe_subscription_id is not null and b.stripe_subscription_id<>p_subscription_id then return 'subscription_mismatch'; end if;
 insert into lnk_core.stripe_events(event_id,event_type,stripe_created_at) values(p_event_id,p_event_type,p_event_created_at)
 on conflict(event_id) do nothing returning event_id into inserted;
 if inserted is null then return 'duplicate'; end if;
 if b.last_event_created_at is not null and b.last_event_created_at>p_event_created_at then return 'stale'; end if;
 update lnk_core.billing_accounts set stripe_subscription_id=p_subscription_id,plan_code=p_plan_code,
 billing_interval=p_billing_interval,subscription_status=p_status,current_period_end=p_period_end,
 last_event_created_at=p_event_created_at,updated_at=clock_timestamp() where tenant_id=b.tenant_id;
 return 'applied';
end $$;
revoke all on function public.lnk_apply_subscription_event_staging(text,text,timestamptz,text,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.lnk_apply_subscription_event_staging(text,text,timestamptz,text,text,text,text,text,timestamptz) to service_role;
commit;