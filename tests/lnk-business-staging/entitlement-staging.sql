-- Isolated staging only. Production requires livemode=true and separate release review.
CREATE OR REPLACE FUNCTION lnk_core.ws_can_write(p_tenant uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$ SELECT EXISTS (SELECT 1 FROM lnk_core.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid())
AND (EXISTS (SELECT 1 FROM lnk_core.trials t WHERE t.tenant_id=p_tenant AND t.started_at<=now() AND t.expires_at>now())
OR EXISTS (SELECT 1 FROM lnk_core.billing_accounts b WHERE b.tenant_id=p_tenant AND b.livemode=false AND b.subscription_status IN ('active','trialing') AND b.current_period_end>now())); $$;
REVOKE ALL ON FUNCTION lnk_core.ws_can_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION lnk_core.ws_can_write(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.lnk_ws_can_write(p_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT lnk_core.ws_can_write(p_tenant); $$;
REVOKE ALL ON FUNCTION public.lnk_ws_can_write(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lnk_ws_can_write(uuid) TO authenticated;
CREATE POLICY ws_projects_entitled_insert ON lnk_core.workspace_projects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (lnk_core.ws_can_write(tenant_id));
CREATE POLICY ws_projects_entitled_update ON lnk_core.workspace_projects AS RESTRICTIVE FOR UPDATE TO authenticated USING (lnk_core.ws_can_write(tenant_id)) WITH CHECK (lnk_core.ws_can_write(tenant_id));
CREATE POLICY ws_records_entitled_insert ON lnk_core.workspace_records AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (lnk_core.ws_can_write(tenant_id));
CREATE POLICY ws_records_entitled_update ON lnk_core.workspace_records AS RESTRICTIVE FOR UPDATE TO authenticated USING (lnk_core.ws_can_write(tenant_id)) WITH CHECK (lnk_core.ws_can_write(tenant_id));
CREATE OR REPLACE FUNCTION lnk_core.ws_ai_reserve(p_tenant uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid:=auth.uid(); day_start timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if not lnk_core.ws_can_write(p_tenant) then raise exception 'Preizkus je potekel. Potrebna je aktivna naročnina.' using errcode='42501';end if;
 if actor_id is null or not exists(select 1 from auth.users where id=actor_id and email_confirmed_at is not null) or not exists(select 1 from lnk_core.memberships where tenant_id=p_tenant and user_id=actor_id and role in ('owner','admin','member','accountant')) then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(1967881202);
 if (select count(*) from lnk_core.workspace_ai_usage where created_at>=day_start)>=20 or (select count(*) from lnk_core.workspace_ai_usage where actor=actor_id and created_at>=day_start)>=5 then return false;end if;
 insert into lnk_core.workspace_ai_usage(actor,tenant_id) values(actor_id,p_tenant);
 return true;
end;$function$
;

CREATE OR REPLACE FUNCTION lnk_core.ws_invite(p_tenant uuid, p_email text, p_role text, p_project uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); new_id uuid; normalized text:=lower(btrim(p_email));
begin
 if not lnk_core.ws_can_write(p_tenant) then raise exception 'Preizkus je potekel. Potrebna je aktivna naročnina.' using errcode='42501';end if;
 if actor is null or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null) or not exists(select 1 from lnk_core.memberships m where m.tenant_id=p_tenant and m.user_id=actor and m.role='owner') then raise exception 'Owner required' using errcode='42501';end if;
 if normalized is null or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(normalized)>254 then raise exception 'Invalid email';end if;
 if p_role not in ('member','accountant','viewer','client') then raise exception 'Invalid role';end if;
 if p_role='client' and not exists(select 1 from lnk_core.workspace_projects p where p.tenant_id=p_tenant and p.id=p_project) then raise exception 'Invalid project';end if;
 insert into lnk_core.workspace_invites(tenant_id,project_id,email,role,created_by) values(p_tenant,p_project,normalized,p_role,actor) returning id into new_id;
 return new_id;
end $function$
;
