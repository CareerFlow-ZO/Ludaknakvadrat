-- Retry only a provider-verified expired Checkout Session. No active subscription can be replaced.
create or replace function lnk_business_live.checkout_retry_expired(
 p_tenant uuid, p_actor uuid, p_attempt uuid, p_session text, p_customer text
) returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql security definer set search_path to '' as $$
begin
 if p_session is null or p_session !~ '^cs_live_[A-Za-z0-9]+$' or p_customer is null or p_customer !~ '^cus_[A-Za-z0-9]+$' then raise exception 'Invalid Stripe identifiers' using errcode='22023';end if;
 if not exists(select 1 from lnk_business_live.tenants t join lnk_business_live.memberships m on m.tenant_id=t.id join auth.users u on u.id=m.user_id where t.id=p_tenant and t.country_code='SI' and m.user_id=p_actor and m.role='owner' and u.email_confirmed_at is not null) then raise exception 'Eligible verified SI owner required' using errcode='42501';end if;
 perform 1 from lnk_business_live.tenants t where t.id=p_tenant for update;
 perform 1 from lnk_business_live.billing_accounts b where b.tenant_id=p_tenant and b.stripe_customer_id=p_customer and b.livemode=true and b.stripe_subscription_id is null and b.subscription_status='none' for update;
 if not found then raise exception 'Billing account unavailable' using errcode='42501'; end if;
 return query update lnk_business_live.checkout_attempts ca
 set id=gen_random_uuid(),stripe_session_id=null,created_at=clock_timestamp()
 where ca.tenant_id=p_tenant and ca.id=p_attempt and ca.stripe_session_id=p_session
 returning ca.id,p_customer,ca.stripe_session_id,ca.created_at;
 if not found then raise exception 'Checkout attempt changed' using errcode='40001'; end if;
end;$$;
revoke all on function lnk_business_live.checkout_retry_expired(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function lnk_business_live.checkout_retry_expired(uuid,uuid,uuid,text,text) to service_role;
create or replace function public.lnk_live_checkout_retry_expired_live(p_tenant uuid,p_actor uuid,p_attempt uuid,p_session text,p_customer text)
returns table(attempt_id uuid,customer_id text,session_id text,created_at timestamptz)
language plpgsql security invoker set search_path to '' as $$
begin
 if current_user <> 'service_role' then raise exception 'Server role required' using errcode='42501'; end if;
 return query select * from lnk_business_live.checkout_retry_expired(p_tenant,p_actor,p_attempt,p_session,p_customer);
end;$$;
revoke all on function public.lnk_live_checkout_retry_expired_live(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.lnk_live_checkout_retry_expired_live(uuid,uuid,uuid,text,text) to service_role;
