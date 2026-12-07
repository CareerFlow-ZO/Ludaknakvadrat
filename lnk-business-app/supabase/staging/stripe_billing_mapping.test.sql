begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values
('f0000000-0000-4000-8000-000000000031','qa-stripe-a@example.invalid',now(),now(),now()),
('f0000000-0000-4000-8000-000000000032','qa-stripe-b@example.invalid',now(),now(),now());
insert into lnk_core.tenants(id,legal_name,country_code) values
('f0000000-0000-4000-8000-000000000041','QA Stripe A','SI'),
('f0000000-0000-4000-8000-000000000042','QA Stripe B','HR');
insert into lnk_core.memberships(tenant_id,user_id,role) values
('f0000000-0000-4000-8000-000000000041','f0000000-0000-4000-8000-000000000031','owner'),
('f0000000-0000-4000-8000-000000000042','f0000000-0000-4000-8000-000000000032','owner');
insert into lnk_core.billing_accounts(tenant_id,stripe_customer_id,stripe_subscription_id,plan_code,billing_interval,subscription_status)
values('f0000000-0000-4000-8000-000000000041','cus_QAAlpha','sub_QAAlpha','pro','month','active');
insert into lnk_core.stripe_events(event_id,event_type,stripe_created_at) values('evt_QAAlpha','invoice.paid',now());
do $$ begin
 begin
 insert into lnk_core.stripe_events(event_id,event_type,stripe_created_at) values('evt_QAAlpha','invoice.paid',now());
 raise exception 'Duplicate event accepted';
 exception when unique_violation then null;end;
 begin
 insert into lnk_core.billing_accounts(tenant_id,stripe_customer_id,livemode) values('f0000000-0000-4000-8000-000000000042','cus_QABeta',true);
 raise exception 'Live billing accepted in sandbox';
 exception when check_violation then null;end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000031","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.lnk_get_billing_status_staging('f0000000-0000-4000-8000-000000000041') where plan_code='pro')<>1 then raise exception 'Owner billing status inaccessible';end if;
 begin
 perform stripe_customer_id from lnk_core.billing_accounts;
 raise exception 'Sensitive Stripe identifier exposed';
 exception when insufficient_privilege then null;end;
 begin
 update lnk_core.billing_accounts set subscription_status='active';
 raise exception 'Client was able to grant paid status';
 exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000032","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.lnk_get_billing_status_staging('f0000000-0000-4000-8000-000000000041'))<>0 then raise exception 'Billing cross-tenant leak';end if;
end $$;
reset role;
rollback;