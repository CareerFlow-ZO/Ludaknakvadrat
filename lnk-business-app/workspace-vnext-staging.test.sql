
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values
 ('d0c71000-0000-4000-8000-000000000001','owner-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000002','employee-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000003','client-qa@example.test',now(),now(),now()),
 ('d0c71000-0000-4000-8000-000000000004','other-qa@example.test',now(),now(),now());
insert into lnk_core.tenants(id,legal_name,country_code) values('d0c71000-0000-4000-8000-000000000010','QA staging','SI'),('d0c71000-0000-4000-8000-000000000011','QA other','SI');
insert into lnk_core.memberships(tenant_id,user_id,role) values('d0c71000-0000-4000-8000-000000000010','d0c71000-0000-4000-8000-000000000001','owner'),('d0c71000-0000-4000-8000-000000000011','d0c71000-0000-4000-8000-000000000004','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000001',true);
do $test$
declare p uuid; q uuid; inv uuid; c uuid;
begin
 p:=public.lnk_ws_create_project('d0c71000-0000-4000-8000-000000000010','Client project',null);
 q:=public.lnk_ws_create_project('d0c71000-0000-4000-8000-000000000010','Private project',null);
 perform public.lnk_ws_create_record('d0c71000-0000-4000-8000-000000000010','invoice_draft','Internal invoice','draft',10000,null);
 perform public.lnk_ws_create_record('d0c71000-0000-4000-8000-000000000010','task','Internal task','todo',0,p);
 inv:=public.lnk_ws_invite('d0c71000-0000-4000-8000-000000000010','employee-qa@example.test','member',null);
 c:=public.lnk_ws_invite('d0c71000-0000-4000-8000-000000000010','client-qa@example.test','client',p);
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000004',true);
 if (select count(*) from public.lnk_ws_projects('d0c71000-0000-4000-8000-000000000010'))<>0 then raise exception 'cross tenant read'; end if;
 begin perform public.lnk_ws_accept(inv); raise exception 'wrong email accepted'; exception when insufficient_privilege then null;end;
 begin perform public.lnk_ws_create_project('d0c71000-0000-4000-8000-000000000010','unauthorized',null); raise exception 'cross tenant write';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000002',true);
 if (select count(*) from public.lnk_ws_my_invites())<>1 then raise exception 'employee invite NOT found';end if;
 perform public.lnk_ws_accept(inv);
 if (select count(*) from public.lnk_ws_projects('d0c71000-0000-4000-8000-000000000010'))<>2 then raise exception 'member read incorrect';end if;
 if exists(select 1 from public.lnk_ws_records('d0c71000-0000-4000-8000-000000000010') where kind='invoice_draft') then raise exception 'member invoice leak';end if;
 perform public.lnk_ws_create_record('d0c71000-0000-4000-8000-000000000010','message','Internal message','sent',0,null);
 begin perform public.lnk_ws_invite('d0c71000-0000-4000-8000-000000000010','other-qa@example.test','member',null);raise exception 'member invitation allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000003',true);
 perform public.lnk_ws_accept(c);
 if (select count(*) from public.lnk_ws_client_projects())<>1 then raise exception 'client visibility wrong';end if;
 if (select count(*) from public.lnk_ws_projects('d0c71000-0000-4000-8000-000000000010'))<>1 then raise exception 'client project isolation wrong';end if;
 if (select count(*) from public.lnk_ws_records('d0c71000-0000-4000-8000-000000000010'))<>0 then raise exception 'client internal data leak';end if;
 begin perform public.lnk_ws_create_project('d0c71000-0000-4000-8000-000000000010','client unauthorized',null);raise exception 'client write allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000001',true);
 if not public.lnk_ws_remove_client('d0c71000-0000-4000-8000-000000000010',p,'d0c71000-0000-4000-8000-000000000003') then raise exception 'client revocation failed';end if;
 if not public.lnk_ws_remove_member('d0c71000-0000-4000-8000-000000000010','d0c71000-0000-4000-8000-000000000002') then raise exception 'member revocation failed';end if;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000003',true);
 if (select count(*) from public.lnk_ws_client_projects())<>0 then raise exception 'revoked client access';end if;
 perform set_config('request.jwt.claim.sub','d0c71000-0000-4000-8000-000000000002',true);
 if (select count(*) from public.lnk_ws_projects('d0c71000-0000-4000-8000-000000000010'))<>0 then raise exception 'revoked member access';end if;
end $test$;
reset role;
select 'PASS: owner, employee, client, cross-tenant isolation, invoice visibility, grant/revoke' as result;
rollback;
