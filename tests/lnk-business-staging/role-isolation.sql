-- LNK BUSINESS staging only (hcunktpmkwrdmtksbqfo).
-- Execute as database administrator on the isolated staging project only.
-- Creates synthetic users with no credentials, tests as authenticated role, rolls back all fixtures.
-- Never run this script in production.
begin;
do $qa$
declare
 o uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); x uuid:=gen_random_uuid();
 t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); p3 uuid:=gen_random_uuid();
 ie uuid; ic uuid; iv uuid; ia uuid; invoice_id uuid:=gen_random_uuid(); msg_id uuid:=gen_random_uuid(); unused uuid;
begin
 insert into auth.users(id,email,email_confirmed_at,aud,role) select u, u::text||'@qa.example.test',now(),'authenticated','authenticated' from unnest(array[o,e,c,v,a,x]) u;
 insert into lnk_core.tenants(id,legal_name,country_code) values(t,'QA transaction A','SI'),(t2,'QA transaction B','SI');
 insert into lnk_core.memberships(tenant_id,user_id,role) values(t,o,'owner'),(t2,x,'owner');
 insert into lnk_core.trials(tenant_id,activated_by,started_at,expires_at) values(t,o,now()-interval '1 day',now()+interval '13 days'),(t2,x,now()-interval '1 day',now()+interval '13 days');
 insert into lnk_core.workspace_projects(id,tenant_id,title,created_by) values(p,t,'Shared project',o),(p2,t,'Private project',o),(p3,t2,'Other company project',x);
 insert into lnk_core.workspace_records(id,tenant_id,kind,title,state,amount_cents,created_by) values(invoice_id,t,'invoice_draft','Fake invoice','draft',100,o),(msg_id,t,'message','Fake team chat','sent',0,o);
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',o::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 if (select count(*) from public.lnk_ws_projects(t))<>2 then raise exception 'owner project read failed';end if;
 if (select count(*) from public.lnk_ws_projects(t2))<>0 then raise exception 'cross-company owner read leak';end if;
 ie:=public.lnk_ws_invite(t,e::text||'@qa.example.test','member',null);
 ic:=public.lnk_ws_invite(t,c::text||'@qa.example.test','client',p);
 iv:=public.lnk_ws_invite(t,v::text||'@qa.example.test','viewer',null);
 ia:=public.lnk_ws_invite(t,a::text||'@qa.example.test','accountant',null);
 perform set_config('request.jwt.claim.sub', x::text,true);perform set_config('request.jwt.claims',json_build_object('sub',x,'role','authenticated')::text,true);
 if (select count(*) from public.lnk_ws_my_invites() where id in (ic,ie,iv,ia))<>0 then raise exception 'invite leaked';end if;
 begin perform public.lnk_ws_accept(ic);raise exception 'wrong email accepted';exception when insufficient_privilege then null;end;
 if (select count(*) from public.lnk_ws_projects(t))<>0 or (select count(*) from public.lnk_ws_records(t))<>0 then raise exception 'outsider leak';end if;
 perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',json_build_object('sub',c,'role','authenticated')::text,true);
 if (select count(*) from public.lnk_ws_my_invites() where id=ic)<>1 then raise exception 'client invite absent';end if;
 perform public.lnk_ws_accept(ic);
 if (select count(*) from public.lnk_ws_client_projects() where project_id=p)<>1 or (select count(*) from public.lnk_ws_client_projects())<>1 then raise exception 'client project isolation failed';end if;
 if (select count(*) from public.lnk_ws_projects(t))<>1 or (select count(*) from public.lnk_ws_projects(t2))<>0 or (select count(*) from public.lnk_ws_records(t))<>0 then raise exception 'client data leak';end if;
 if public.lnk_ws_update_project(p,'done') is not null then raise exception 'client write leak';end if;
 begin perform public.lnk_ws_accept(ic);raise exception 'invite replay accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',json_build_object('sub',e,'role','authenticated')::text,true);
 perform public.lnk_ws_accept(ie);
 if (select count(*) from public.lnk_ws_projects(t))<>2 or (select count(*) from public.lnk_ws_projects(t2))<>0 or (select count(*) from public.lnk_ws_records(t) where kind='invoice_draft')<>0 then raise exception 'employee isolation failed';end if;
 if public.lnk_ws_update_project(p,'active') is null then raise exception 'employee project edit denied';end if;
 if public.lnk_ws_update_record(invoice_id,'pending') is not null then raise exception 'employee invoice write leak';end if;
 begin perform public.lnk_ws_invite(t,x::text||'@qa.example.test','member',null);raise exception 'employee may invite';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub', v::text,true);perform set_config('request.jwt.claims',json_build_object('sub',v,'role','authenticated')::text,true);
 perform public.lnk_ws_accept(iv);
 if (select count(*) from public.lnk_ws_projects(t))<>2 or (select count(*) from public.lnk_ws_records(t) where kind='invoice_draft')<>0 or public.lnk_ws_update_project(p,'done') is not null then raise exception 'viewer isolation failed';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 perform public.lnk_ws_accept(ia);
 if (select count(*) from public.lnk_ws_records(t) where kind='invoice_draft')<>1 or public.lnk_ws_update_record(invoice_id,'pending') is null or public.lnk_ws_update_project(p,'done') is not null then raise exception 'accountant permissions failed';end if;
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',json_build_object('sub',o,'role','authenticated')::text,true);
 if not public.lnk_ws_remove_client(t,p,c) or not public.lnk_ws_remove_member(t,e) then raise exception 'owner removal failed';end if;
 perform set_config('request.jwt.claim.sub',c::text,true);perform set_config('request.jwt.claims',json_build_object('sub',c,'role','authenticated')::text,true);
 if (select count(*) from public.lnk_ws_client_projects())<>0 then raise exception 'client removal failed';end if;
 perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',json_build_object('sub',e,'role','authenticated')::text,true);
 if (select count(*) from public.lnk_ws_projects(t))<>0 then raise exception 'employee removal failed';end if;
 execute 'reset role';
end $qa$;
rollback;
select 'PASS: owner, employee, client, viewer, accountant, outsider; wrong-email, replay, revocation, cross-tenant isolation; all fixtures rolled back' as result;
