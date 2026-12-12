-- ADR-052. Temporary access capabilities only. Disclosure, purpose evidence
-- and the paid channel receipt stay in the governed runtime tables (0043).
begin;

create table app.mary_video_invitations (
  tenant_id app.uuid_v7 not null,
  id app.uuid_v7 not null,
  agent_id app.uuid_v7 not null,
  sponsor_actor_id app.uuid_v7 not null,
  persona_id text not null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  issued_at timestamptz not null default now(),
  starts_at timestamptz not null,
  revoked_at timestamptz,
  accepted_at timestamptz,
  disclosure_hash text check (disclosure_hash ~ '^[a-f0-9]{64}$'),
  stop_hash text unique check (stop_hash ~ '^[a-f0-9]{64}$' and stop_hash <> token_hash),
  stop_claimed_at timestamptz,
  stop_reservation_id app.uuid_v7,
  stop_confirmed_at timestamptz,
  primary key (tenant_id,id),
  foreign key (tenant_id,stop_reservation_id) references public.provider_effect_reservations(tenant_id,id) on delete cascade,
  foreign key (tenant_id,agent_id) references public.agents(tenant_id,id) on delete cascade,
  foreign key (tenant_id,sponsor_actor_id) references public.user_tenant_memberships(tenant_id,actor_id) on delete cascade,
  check (starts_at between issued_at and issued_at + interval '30 days'),
  check (accepted_at is null or (revoked_at is null and accepted_at >= starts_at - interval '10 minutes'
    and accepted_at < starts_at + interval '30 minutes')),
  check ((accepted_at is null) = (stop_hash is null) and (accepted_at is null) = (disclosure_hash is null)),
  check (stop_claimed_at is null or accepted_at is not null),
  check ((stop_claimed_at is null)=(stop_reservation_id is null)),
  check (stop_confirmed_at is null or stop_claimed_at is not null)
);
create index mary_invitations_issued on app.mary_video_invitations(tenant_id,issued_at);
alter table app.mary_video_invitations enable row level security;
alter table app.mary_video_invitations force row level security;
revoke all on app.mary_video_invitations from public,anon,authenticated,service_role;
create trigger data_governance_write_fence before insert or update or delete on app.mary_video_invitations
  for each row execute function app.enforce_data_governance_write_fence();

-- The 0071 catalog inventories public relations. Purge this private cache
-- while the tenant is still open, before the disposition fence is committed.
-- Guard every deletion, including foreign-key cascades. If another
-- disposition owns the governance lock, fail closed rather than invert the
-- tenant/row lock order by waiting here.
create function app.mary_check_hold() returns trigger
language plpgsql security definer set search_path='' as $$
declare prior_scope text:=current_setting('app.tenant_id',true);
begin
  perform set_config('app.tenant_id',old.tenant_id::text,true);
  if not pg_try_advisory_xact_lock(app.data_governance_tenant_lock_key(old.tenant_id))
    or exists(select 1 from public.data_legal_holds where tenant_id=old.tenant_id and state='active')
  then raise exception 'invitation disposition blocked' using errcode='55000'; end if;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return old;
end $$;
revoke all on function app.mary_check_hold() from public,anon,authenticated,service_role;
create trigger mary_check_hold before delete on app.mary_video_invitations
  for each row execute function app.mary_check_hold();

create function app.mary_purge_before_fence() returns trigger
language plpgsql security definer set search_path='' as $$
declare prior_scope text:=current_setting('app.tenant_id',true);
begin
  perform set_config('app.tenant_id',old.id::text,true);
  delete from app.mary_video_invitations where tenant_id=old.id;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return new;
end $$;
revoke all on function app.mary_purge_before_fence() from public,anon,authenticated,service_role;
create trigger mary_purge_before_fence before update of data_governance_state on public.tenants
  for each row when (old.data_governance_state='open' and new.data_governance_state<>'open')
  execute function app.mary_purge_before_fence();

-- Same authority checks at issue and claim. Lock the rows while deciding,
-- including the original sponsor's current membership and role.
create function app.mary_eligible_persona(p_tenant app.uuid_v7,p_agent app.uuid_v7,p_actor app.uuid_v7)
returns text language sql set search_path='' as $$
  select v.tavus_persona_id
  from public.tenants t
  join public.agents a on a.tenant_id=t.id and a.id=p_agent
  join public.agent_video_config v on v.tenant_id=t.id and v.agent_id=a.id
  join public.agent_brain_config b on b.tenant_id=t.id and b.agent_id=a.id
  join public.user_tenant_memberships m on m.tenant_id=t.id and m.actor_id=p_actor
  where t.id=p_tenant and t.status in ('active','trial') and t.data_governance_state='open'
    and a.status='active' and a.name='Mary' and m.role='tenant_admin'
    and v.language='portuguese' and v.closer_vertical='life_insurance_qualification'
    and v.tavus_persona_id is not null and b.enabled
  for share of t,a,v,b,m
$$;
revoke all on function app.mary_eligible_persona(app.uuid_v7,app.uuid_v7,app.uuid_v7) from public,anon,authenticated,service_role;

create function public.mary_issue_invitation(
  p_id app.uuid_v7,p_agent_id app.uuid_v7,p_token_hash text,p_starts_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
declare sponsor public.user_tenant_memberships%rowtype; persona text;
        prior_scope text:=current_setting('app.tenant_id',true); issued boolean;
begin
  if p_id is null or p_agent_id is null or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_starts_at is null or p_starts_at not between now() and now()+interval '30 days'
  then return false; end if;
  select * into sponsor from public.user_tenant_memberships where user_id=auth.uid() and role='tenant_admin' for share;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(app.data_governance_tenant_lock_key(sponsor.tenant_id));
  persona:=app.mary_eligible_persona(sponsor.tenant_id,p_agent_id,sponsor.actor_id);
  if persona is null then return false; end if;

  -- Expired credentials never work. On each issue discard records older
  -- than one day after the appointment. Count revoked links against the cap.
  if (select count(*) from app.mary_video_invitations
      where tenant_id=sponsor.tenant_id and issued_at>=now()-interval '24 hours')>=60 then return false; end if;
  perform set_config('app.tenant_id',sponsor.tenant_id::text,true);
  if not exists(select 1 from public.data_legal_holds where tenant_id=sponsor.tenant_id and state='active') then
    delete from app.mary_video_invitations where tenant_id=sponsor.tenant_id and starts_at<now()-interval '24 hours';
  end if;
  insert into app.mary_video_invitations(tenant_id,id,agent_id,sponsor_actor_id,persona_id,token_hash,starts_at)
    values(sponsor.tenant_id,p_id,p_agent_id,sponsor.actor_id,persona,p_token_hash,p_starts_at)
    on conflict do nothing;
  issued:=found;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return issued;
end $$;

create function public.mary_revoke_invitation(p_id app.uuid_v7) returns boolean
language plpgsql security definer set search_path='' as $$
declare account app.uuid_v7; prior_scope text:=current_setting('app.tenant_id',true); revoked boolean;
begin
  select tenant_id into account from public.user_tenant_memberships where user_id=auth.uid() and role='tenant_admin' for share;
  if not found then return false; end if;
  perform set_config('app.tenant_id',account::text,true);
  update app.mary_video_invitations set revoked_at=clock_timestamp()
    where tenant_id=account and id=p_id and accepted_at is null and revoked_at is null;
  revoked:=found;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return revoked;
end $$;

create function public.mary_claim_invitation_service(
  p_token_hash text,p_stop_hash text,p_disclosure_hash text,
  p_expected_tenant app.uuid_v7,p_expected_agent app.uuid_v7,p_expected_persona text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare invitation app.mary_video_invitations%rowtype; accepted timestamptz;
        prior_scope text:=current_setting('app.tenant_id',true);
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' or p_stop_hash is null or p_stop_hash !~ '^[a-f0-9]{64}$'
    or p_stop_hash=p_token_hash or p_disclosure_hash is null or p_disclosure_hash !~ '^[a-f0-9]{64}$'
    or p_expected_tenant is null or p_expected_agent is null or p_expected_persona is null then return null; end if;
  select * into invitation from app.mary_video_invitations
    where tenant_id=p_expected_tenant and agent_id=p_expected_agent and persona_id=p_expected_persona
      and token_hash=p_token_hash and accepted_at is null and revoked_at is null for update;
  if not found then return null; end if;
  if app.mary_eligible_persona(invitation.tenant_id,invitation.agent_id,invitation.sponsor_actor_id)
      is distinct from invitation.persona_id then return null; end if;
  accepted:=clock_timestamp();
  if accepted<invitation.starts_at-interval '10 minutes' or accepted>=invitation.starts_at+interval '30 minutes'
    then return null; end if;
  perform set_config('app.tenant_id',p_expected_tenant::text,true);
  update app.mary_video_invitations set accepted_at=accepted,disclosure_hash=p_disclosure_hash,stop_hash=p_stop_hash
    where tenant_id=invitation.tenant_id and id=invitation.id;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return jsonb_build_object(
    'schema_version','2.0.0','invitation_id',invitation.id,'tenant_id',invitation.tenant_id,
    'agent_id',invitation.agent_id,'sponsor_actor_id',invitation.sponsor_actor_id,
    'disclosure_version','mary-life-pt-v1','disclosure_hash',p_disclosure_hash,'accepted_at',accepted
  );
exception when unique_violation then return null;
end $$;

-- A stop leases exactly one bound conversation. If the client leaves during
-- creation or the server fails mid-request, the same capability can retry.
create function public.mary_stop_invitation_service(p_stop_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation app.mary_video_invitations%rowtype; receipt jsonb;
        prior_scope text:=current_setting('app.tenant_id',true);
begin
  if p_stop_hash is null or p_stop_hash !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into invitation from app.mary_video_invitations
    where stop_hash=p_stop_hash and accepted_at is not null and stop_confirmed_at is null for update;
  if not found or invitation.accepted_at<=clock_timestamp()-interval '1 hour'
    or invitation.stop_claimed_at>clock_timestamp()-interval '60 seconds' then return null; end if;
  select jsonb_build_object('invitation_id',invitation.id,'tenant_id',invitation.tenant_id,
    'agent_id',invitation.agent_id,'provider_ref',r.provider_ref,'reservation_id',r.id) into strict receipt
  from public.provider_effect_reservations r
  join public.portal_runtime_provider_channel_receipts c on c.tenant_id=r.tenant_id
    and c.reservation_id=r.id and c.provider_id=r.provider_id and c.provider_ref=r.provider_ref
  join public.portal_runtime_channel_bindings b on b.tenant_id=c.tenant_id
    and b.id=c.binding_id and b.agent_id=r.agent_id and b.actor_id=invitation.sponsor_actor_id
  join public.consent_evidence e on e.tenant_id=b.tenant_id and e.session_id=b.session_id
    and e.id=b.essential_consent_id and e.subject_ref='life-guest:'||invitation.id::text
  join public.disclosure_records d on d.tenant_id=b.tenant_id and d.session_id=b.session_id
    and d.id=b.disclosure_id and d.version='mary-life-pt-v1' and d.content_hash=invitation.disclosure_hash
  where r.tenant_id=invitation.tenant_id and r.agent_id=invitation.agent_id
    and r.provider_id='tavus' and r.state='committed' and b.channel_kind='tavus_video'
    and r.related_ref=invitation.id::text
    and r.idempotency_key='effect:'||left(app.sha256_text(invitation.id::text||chr(31)||'tavus:mary-life'),40);
  if invitation.stop_reservation_id is not null
     and invitation.stop_reservation_id::text<>receipt->>'reservation_id' then return null; end if;
  perform set_config('app.tenant_id',invitation.tenant_id::text,true);
  update app.mary_video_invitations set stop_claimed_at=clock_timestamp(),
    stop_reservation_id=(receipt->>'reservation_id')::app.uuid_v7
    where tenant_id=invitation.tenant_id and id=invitation.id;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return receipt;
exception when no_data_found or too_many_rows then return null;
end $$;

-- Only service-side provider acknowledgement can seal a leased stop.
-- A late success after a retry is conclusive for the same reservation.
create function public.mary_stopped_invitation_service(p_stop_hash text,p_reservation_id app.uuid_v7)
returns boolean language plpgsql security definer set search_path='' as $$
declare invitation app.mary_video_invitations%rowtype;
        prior_scope text:=current_setting('app.tenant_id',true); sealed boolean;
begin
  if p_stop_hash is null or p_stop_hash !~ '^[a-f0-9]{64}$' or p_reservation_id is null then return false; end if;
  select * into invitation from app.mary_video_invitations
    where stop_hash=p_stop_hash and stop_reservation_id=p_reservation_id for update;
  if not found then return false; end if;
  if invitation.stop_confirmed_at is not null then return true; end if;
  perform set_config('app.tenant_id',invitation.tenant_id::text,true);
  update app.mary_video_invitations set stop_confirmed_at=clock_timestamp()
    where tenant_id=invitation.tenant_id and id=invitation.id;
  sealed:=found;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return sealed;
end $$;

revoke all on function public.mary_issue_invitation(app.uuid_v7,app.uuid_v7,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.mary_revoke_invitation(app.uuid_v7) from public,anon,authenticated,service_role;
revoke all on function public.mary_claim_invitation_service(text,text,text,app.uuid_v7,app.uuid_v7,text) from public,anon,authenticated,service_role;
revoke all on function public.mary_stop_invitation_service(text) from public,anon,authenticated,service_role;
revoke all on function public.mary_stopped_invitation_service(text,app.uuid_v7) from public,anon,authenticated,service_role;
grant execute on function public.mary_issue_invitation(app.uuid_v7,app.uuid_v7,text,timestamptz) to authenticated;
grant execute on function public.mary_revoke_invitation(app.uuid_v7) to authenticated;
grant execute on function public.mary_claim_invitation_service(text,text,text,app.uuid_v7,app.uuid_v7,text) to service_role;
grant execute on function public.mary_stop_invitation_service(text) to service_role;
grant execute on function public.mary_stopped_invitation_service(text,app.uuid_v7) to service_role;

commit;
