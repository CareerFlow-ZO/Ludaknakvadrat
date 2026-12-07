begin;
insert into lnk_core.tenants(id,legal_name,country_code) values('f0000000-0000-4000-8000-000000000051','QA Stripe event','SI');
insert into lnk_core.billing_accounts(tenant_id,stripe_customer_id) values('f0000000-0000-4000-8000-000000000051','cus_QAWebhook');
set local role service_role;
do $$ declare result text;begin
 result:=public.lnk_apply_subscription_event_staging('evt_QAFirst','customer.subscription.created','2026-12-07T00:00:00Z','cus_QAWebhook','sub_QAWebhook','pro','month','active','2027-01-07T00:00:00Z');
 if result<>'applied' then raise exception 'Expected applied';end if;
 result:=public.lnk_apply_subscription_event_staging('evt_QAFirst','customer.subscription.created','2026-12-07T00:00:00Z','cus_QAWebhook','sub_QAWebhook','pro','month','active','2027-01-07T00:00:00Z');
 if result<>'duplicate' then raise exception 'Expected duplicate';end if;
 result:=public.lnk_apply_subscription_event_staging('evt_QAStale','customer.subscription.updated','2026-12-06T00:00:00Z','cus_QAWebhook','sub_QAWebhook','pro','month','past_due',null);
 if result<>'stale' then raise exception 'Expected stale';end if;
 if (select subscription_status from lnk_core.billing_accounts where stripe_customer_id='cus_QAWebhook')<>'active' then raise exception 'Stale event changed status';end if;
 result:=public.lnk_apply_subscription_event_staging('evt_QAOther','customer.subscription.updated','2026-12-08T00:00:00Z','cus_QAWebhook','sub_QAOther','pro','month','active',null);
 if result<>'subscription_mismatch' then raise exception 'Wrong subscription accepted';end if;
 result:=public.lnk_apply_subscription_event_staging('evt_QAUnknown','customer.subscription.updated','2026-12-08T00:00:00Z','cus_QAUnknown','sub_QAOther','pro','month','active',null);
 if result<>'unmapped_customer' then raise exception 'Unknown customer accepted';end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
 begin perform public.lnk_apply_subscription_event_staging('evt_QAForged','customer.subscription.updated',now(),'cus_QAWebhook','sub_QAWebhook','pro','month','active',null);raise exception 'Client can forge event';exception when insufficient_privilege then null;end;
end $$;
reset role;rollback;