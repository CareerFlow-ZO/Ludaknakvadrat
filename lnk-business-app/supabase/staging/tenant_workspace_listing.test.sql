begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values
('f0000000-0000-4000-8000-000000000021','qa-list-a@example.invalid',now(),now(),now()),
('f0000000-0000-4000-8000-000000000022','qa-list-b@example.invalid',now(),now(),now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000021","role":"authenticated"}',true);
do $$ begin
 perform public.lnk_create_workspace_staging('QA List A','SI');
 if (select count(*) from public.lnk_list_my_workspaces_staging() where trial_status='trial' and days_remaining=14)<>1 then raise exception 'Owner status missing'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000022","role":"authenticated"}',true);
do $$ begin
 if (select count(*) from public.lnk_list_my_workspaces_staging())<>0 then raise exception 'Cross-tenant listing leak'; end if;
 perform public.lnk_create_workspace_staging('QA List B','HR');
 if (select count(*) from public.lnk_list_my_workspaces_staging() where legal_name='QA List B' and trial_status='trial')<>1 then raise exception 'Second owner status missing'; end if;
end $$;
reset role;
rollback;