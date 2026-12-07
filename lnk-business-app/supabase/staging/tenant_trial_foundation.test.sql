-- STAGING ONLY. Run after tenant_trial_foundation.sql in a disposable database.
-- This transaction uses synthetic users and rolls back all test data.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at)
values ('f0000000-0000-4000-8000-000000000011','qa-tenant-a@example.invalid',now(),now(),now()),
       ('f0000000-0000-4000-8000-000000000012','qa-tenant-b@example.invalid',now(),now(),now()),
       ('f0000000-0000-4000-8000-000000000013','qa-tenant-c@example.invalid',null,now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000011","role":"authenticated"}',true);
do $$
declare t record;
begin
 select * into t from public.lnk_create_workspace_staging('QA Alpha','SI');
 if t.trial_started_at is null or t.trial_expires_at-t.trial_started_at<>interval '336 hours' then
   raise exception 'Trial duration mismatch';
 end if;
 select * into t from public.lnk_create_workspace_staging('QA Alpha Two','HR');
 if t.trial_started_at is not null then raise exception 'Duplicate trial'; end if;
 if (select count(*) from lnk_core.tenants)<>2 then raise exception 'Owner tenant read failed'; end if;
 if (select count(*) from lnk_core.trials)<>1 then raise exception 'Trial count mismatch'; end if;
 begin
   update lnk_core.trials set expires_at=now()+interval '90 days';
   raise exception 'Client was able to change expiry';
 exception when insufficient_privilege then null; end;
 begin
   insert into lnk_core.memberships(tenant_id,user_id,role)
   values(t.tenant_id,'f0000000-0000-4000-8000-000000000012','owner');
   raise exception 'Client was able to grant membership';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000012","role":"authenticated"}',true);
do $$
begin
 if (select count(*) from lnk_core.tenants)<>0 or (select count(*) from lnk_core.trials)<>0 then
   raise exception 'Cross-tenant information leakage'; end if;
 perform public.lnk_create_workspace_staging('QA Beta','DE');
 if (select count(*) from lnk_core.tenants)<>1 or (select count(*) from lnk_core.trials)<>1 then
   raise exception 'Second owner isolation failed'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000013","role":"authenticated"}',true);
do $$
begin
 begin
  perform public.lnk_create_workspace_staging('QA Unverified','SI');
  raise exception 'Unverified account was able to activate';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$
begin
 begin
   perform public.lnk_create_workspace_staging('QA Anonymous','SI');
   raise exception 'Anonymous account was able to activate';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
