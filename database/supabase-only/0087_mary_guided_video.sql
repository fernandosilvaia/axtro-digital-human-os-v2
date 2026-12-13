-- ADR-057. The pilot operator pins an existing permit to one unresolved lookup.
-- Neither the AI ledger nor the strict admission function is repurposed.
begin;
alter table app.mary_pilot_permits add column guided_lookup_hash text
  check (guided_lookup_hash is null or (replaces_id is not null and guided_lookup_hash ~ '^[0-9a-f]{64}$'));

-- Service-owned binding. Do not admit by count alone. Read the entire pending set
-- and the original incident in one snapshot, without returning any identifiers.
create function public.portal_mary_guided_incident_service(
  p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,p_idempotency_key text,p_persona_id text,p_lookup_hash text
) returns boolean language sql stable security definer set search_path='' as $$
  select (select count(*)=1 from public.ai_usage_reservations where state in ('unknown','reserved','provider_in_flight'))
  and exists(
    select 1 from app.mary_pilot_permits p
      join public.tenants t on t.id=p.tenant_id and t.status='active' and t.data_governance_state='open'
      join public.agents a on a.tenant_id=p.tenant_id and a.id=p.agent_id
        and a.name='Mary' and a.role_type='sales' and a.status='active'
      join public.agent_brain_config c on c.tenant_id=p.tenant_id and c.agent_id=p.agent_id and c.enabled
      join public.agent_video_config v on v.tenant_id=p.tenant_id and v.agent_id=p.agent_id
        and v.tavus_persona_id=p.persona_id and v.tavus_replica_id='r6ae5b6efc9d'
        and v.language='portuguese' and v.closer_vertical='life_insurance_qualification'
      join public.provider_effect_reservations old on old.tenant_id=p.tenant_id
        and old.id=p.replaces_id and old.agent_id=p.agent_id and old.state='released'
        and old.provider_id='tavus' and old.effect_kind='tavus_conversation'
        and old.max_duration_seconds=120 and old.failure_code='provider_rejected'
        and old.release_evidence='reconciliation_absent' and old.idempotency_key<>p.intent_key
      join public.provider_effect_reconciliation_receipts x on x.tenant_id=p.tenant_id
        and x.reservation_id=old.id and x.evidence=old.release_evidence
      join public.ai_usage_reservations r on r.tenant_id=p.tenant_id and r.agent_id=p.agent_id
        and r.operation='knowledge_query_embedding' and r.state='unknown' and r.failure_code='provider_rejected'
        and r.max_input_tokens=1000 and r.max_output_tokens=0 and r.max_cost_usd=0.001
        and r.provider_dispatched_at>=old.created_at and r.provider_dispatched_at<p.issued_at
        and app.sha256_text(r.id::text)=p.guided_lookup_hash
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id and p.intent_key=p_idempotency_key
      and p.persona_id=p_persona_id and p.guided_lookup_hash=p_lookup_hash
      and not exists(select 1 from public.cost_events e where e.tenant_id=p.tenant_id and e.id=r.cost_event_id)
  )
$$;
revoke all on function public.portal_mary_guided_incident_service(app.uuid_v7,app.uuid_v7,text,text,text) from public,anon,authenticated;
grant execute on function public.portal_mary_guided_incident_service(app.uuid_v7,app.uuid_v7,text,text,text) to service_role;

create function public.portal_mary_guided_ready_service(
  p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,p_idempotency_key text,p_persona_id text,p_lookup_hash text
) returns boolean language sql stable security definer set search_path='' as $$
  select public.portal_mary_guided_incident_service(
      p_tenant_id,p_agent_id,p_idempotency_key,p_persona_id,p_lookup_hash)
    and exists(select 1 from app.mary_pilot_permits p
      where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id and p.intent_key=p_idempotency_key
        and p.consumed_at is null and p.expires_at>statement_timestamp()
        and not exists(select 1 from public.provider_effect_reservations e
          where e.tenant_id=p.tenant_id and e.agent_id=p.agent_id and e.id<>p.replaces_id))
$$;
revoke all on function public.portal_mary_guided_ready_service(app.uuid_v7,app.uuid_v7,text,text,text) from public,anon,authenticated;
grant execute on function public.portal_mary_guided_ready_service(app.uuid_v7,app.uuid_v7,text,text,text) to service_role;

-- A consumed permit has a fixed mode even if the lookup is later settled. This
-- read cannot grant a new admission. Used for turn routing and stop recovery.
create function public.portal_mary_used_mode_service(p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,p_idempotency_key text)
returns text language sql stable security definer set search_path='' as $$
  select case when guided_lookup_hash is null then 'generation' else 'guided' end
    from app.mary_pilot_permits
    where tenant_id=p_tenant_id and agent_id=p_agent_id and intent_key=p_idempotency_key and consumed_at is not null
$$;
revoke all on function public.portal_mary_used_mode_service(app.uuid_v7,app.uuid_v7,text) from public,anon,authenticated;
grant execute on function public.portal_mary_used_mode_service(app.uuid_v7,app.uuid_v7,text) to service_role;

-- A used permit alone cannot authorize speech. Check the active media window,
-- essential consent and presenter just before streaming each pilot response.
create function public.portal_mary_turn_mode_service(p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,
  p_idempotency_key text,p_session_id app.uuid_v7) returns text language sql stable security definer set search_path='' as $$
  select case when p.guided_lookup_hash is null then 'generation' else 'guided' end
    from app.mary_pilot_permits p
      join public.tenants t on t.id=p.tenant_id and t.data_governance_state='open'
      join public.agents a on a.tenant_id=p.tenant_id and a.id=p.agent_id
      join public.agent_brain_config c on c.tenant_id=p.tenant_id and c.agent_id=p.agent_id
      join public.agent_video_config v on v.tenant_id=p.tenant_id and v.agent_id=p.agent_id
      join public.provider_effect_reservations r on r.tenant_id=p.tenant_id and r.agent_id=p.agent_id
        and r.idempotency_key=p.intent_key and r.provider_id='tavus' and r.effect_kind='tavus_conversation'
        and r.max_duration_seconds=120
      join public.portal_runtime_provider_channel_receipts pr on pr.tenant_id=r.tenant_id
        and pr.reservation_id=r.id and pr.provider_id='tavus' and pr.provider_ref=r.provider_ref
      join public.portal_runtime_channel_bindings b on b.tenant_id=pr.tenant_id and b.id=pr.binding_id
        and b.agent_id=r.agent_id and b.channel_kind='tavus_video'
      join public.sessions s on s.tenant_id=b.tenant_id and s.id=b.session_id and s.agent_id=b.agent_id
      join public.disclosure_records d on d.tenant_id=s.tenant_id and d.session_id=s.id
        and d.id=b.disclosure_id and d.disclosure_type='ai_identity'
        and d.delivery_channel='visual' and d.version='portal-video-v43'
      join public.consent_evidence e on e.tenant_id=s.tenant_id and e.session_id=s.id
        and e.id=b.essential_consent_id and e.consent_type='essential_processing'
        and e.purpose='runtime_channel_admission' and e.disclosure_version=d.version
        and e.subject_ref='actor:'||b.actor_id::text and e.method='click'
        and e.captured_at>=d.delivered_at
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id and p.intent_key=p_idempotency_key
      and p.consumed_at is not null
      and s.id=p_session_id and s.status in ('ready','active') and s.active_presenter_id=b.presenter_id
      and s.disclosure_status='delivered' and s.consent_status='granted' and b.state='issued'
      and e.status='granted' and e.revoked_at is null and (e.expires_at is null or e.expires_at>statement_timestamp())
      and not exists(select 1 from public.consent_evidence revoked
        where revoked.tenant_id=p.tenant_id and revoked.session_id=s.id
          and revoked.consent_type='essential_processing' and revoked.id<>e.id)
      and r.state='committed' and r.tavus_webhook_capability_revoked_at is null
      and r.provider_dispatched_at<=statement_timestamp() and r.provider_dispatched_at+interval '120 seconds'>statement_timestamp()
      and t.status='active' and p.expires_at>statement_timestamp()
      and a.status='active' and a.name='Mary' and c.enabled
      and v.tavus_persona_id=p.persona_id and v.closer_vertical='life_insurance_qualification'
      and not app.portal_runtime_switch_disabled(p_tenant_id,p_agent_id,'tavus_video','provider_dispatch')
$$;
revoke all on function public.portal_mary_turn_mode_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_mary_turn_mode_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7) to service_role;

-- Preserve the one-shot and termination contract of 0086 under the same locks.
create function app.reserve_mary_video(p_guided boolean,
  p_reservation_id app.uuid_v7,p_cost_event_id app.uuid_v7,p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,
  p_idempotency_key text,p_provider_id text,p_effect_kind text,p_cap_bucket text,p_related_ref text,
  p_meter_event_name text,p_max_duration_seconds integer,p_grant_id app.uuid_v7
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  prior_id uuid;
  result jsonb;
  denied constant jsonb := '{"outcome":"capped","bucket":"pilot"}';
  reason_code constant text := 'Mary one-shot internal reservation';
begin
  if row(p_provider_id,p_effect_kind,p_cap_bucket,p_related_ref,p_max_duration_seconds)
    is distinct from row('tavus'::text,'tavus_conversation'::text,'tavus_video_daily'::text,'portal-presentation'::text,120)
    or p_tenant_id is null or p_agent_id is null then return denied; end if;

  perform pg_advisory_xact_lock(app.data_governance_tenant_lock_key(p_tenant_id));
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text,0));
  if not p_guided and public.portal_mary_generation_ready_service(p_tenant_id,p_agent_id) is not true then
    return denied;
  end if;
  select p.replaces_id into prior_id from app.mary_pilot_permits p
    join public.tenants t on t.id=p.tenant_id and t.status='active' and t.data_governance_state='open'
    join public.agents a on a.tenant_id=p.tenant_id and a.id=p.agent_id
    join public.agent_video_config v on v.tenant_id=p.tenant_id and v.agent_id=p.agent_id
    join public.agent_brain_config c on c.tenant_id=p.tenant_id and c.agent_id=p.agent_id
    join public.portal_runtime_channel_bindings b on b.tenant_id=p.tenant_id and b.agent_id=p.agent_id
    join public.user_tenant_memberships m on m.tenant_id=p.tenant_id and m.actor_id=b.actor_id
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id and p.intent_key=p_idempotency_key
      and (p.guided_lookup_hash is not null)=p_guided
      and (not p_guided or public.portal_mary_guided_ready_service(p.tenant_id,p.agent_id,p.intent_key,p.persona_id,p.guided_lookup_hash))
      and p.consumed_at is null and p.expires_at>clock_timestamp()
      and a.name='Mary' and a.status='active' and a.role_type='sales' and c.enabled
      and v.tavus_persona_id=p.persona_id and v.tavus_replica_id='r6ae5b6efc9d'
      and v.closer_vertical='life_insurance_qualification' and v.language='portuguese'
      and b.id=p_grant_id and b.channel_kind='tavus_video' and b.state='issued'
      and b.expires_at>clock_timestamp() and m.role='tenant_admin'
      and (p.replaces_id is null or b.issued_at>=p.issued_at)
    for update of p;
  if not found or exists(select 1 from public.tenant_subscriptions where tenant_id=p_tenant_id)
    or exists(select 1 from public.portal_billing_exemptions where exempt_tenant=p_tenant_id)
    or exists(select 1 from public.provider_effect_reservations r where r.tenant_id=p_tenant_id
      and r.agent_id=p_agent_id and r.id is distinct from prior_id)
    or (prior_id is not null and not exists(
      select 1 from public.provider_effect_reservations r
      join public.provider_effect_reconciliation_receipts x on x.tenant_id=r.tenant_id and x.reservation_id=r.id
      where r.tenant_id=p_tenant_id and r.agent_id=p_agent_id and r.id=prior_id
        and r.state='released' and r.provider_id='tavus' and r.failure_code='provider_rejected'
        and r.related_ref='portal-presentation' and r.max_duration_seconds=120
        and r.idempotency_key<>p_idempotency_key and r.provider_ref is null and r.provider_url is null
        and r.release_evidence='reconciliation_absent' and x.evidence=r.release_evidence
        and r.tavus_webhook_capability_revoked_at is not null
        and not exists(select 1 from public.cost_events c where c.tenant_id=r.tenant_id and c.id=r.cost_event_id)))
    then return denied; end if;

  -- This row cannot be seen by concurrent transactions. Any exception rolls it back.
  insert into public.portal_billing_exemptions(exempt_tenant,reason) values(p_tenant_id,reason_code);
  result := public.portal_begin_provider_effect_service(p_reservation_id,p_cost_event_id,p_tenant_id,p_agent_id,
    p_idempotency_key,p_provider_id,p_effect_kind,p_cap_bucket,p_related_ref,p_meter_event_name,120);
  delete from public.portal_billing_exemptions where exempt_tenant=p_tenant_id and reason=reason_code;
  if not found then raise exception 'internal reservation cleanup failed'; end if;
  if result->>'outcome'='reserved' then
    update app.mary_pilot_permits set consumed_at=clock_timestamp()
      where tenant_id=p_tenant_id and agent_id=p_agent_id and consumed_at is null;
    if not found then raise exception 'pilot authorization conflict'; end if;
  end if;
  return result;
end $$;
revoke all on function app.reserve_mary_video(boolean,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) from public,anon,authenticated,service_role;

create or replace function public.portal_begin_mary_pilot_service(
  p_reservation_id app.uuid_v7,p_cost_event_id app.uuid_v7,p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,
  p_idempotency_key text,p_provider_id text,p_effect_kind text,p_cap_bucket text,p_related_ref text,
  p_meter_event_name text,p_max_duration_seconds integer,p_grant_id app.uuid_v7
) returns jsonb language sql security definer set search_path='' as $$
  select app.reserve_mary_video(false,
    p_reservation_id,p_cost_event_id,p_tenant_id,p_agent_id,p_idempotency_key,p_provider_id,
    p_effect_kind,p_cap_bucket,p_related_ref,p_meter_event_name,p_max_duration_seconds,p_grant_id)
$$;
revoke all on function public.portal_begin_mary_pilot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_begin_mary_pilot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) to service_role;

create or replace function public.portal_begin_mary_guided_service(
  p_reservation_id app.uuid_v7,p_cost_event_id app.uuid_v7,p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,
  p_idempotency_key text,p_provider_id text,p_effect_kind text,p_cap_bucket text,p_related_ref text,
  p_meter_event_name text,p_max_duration_seconds integer,p_grant_id app.uuid_v7
) returns jsonb language sql security definer set search_path='' as $$
  select app.reserve_mary_video(true,
    p_reservation_id,p_cost_event_id,p_tenant_id,p_agent_id,p_idempotency_key,p_provider_id,
    p_effect_kind,p_cap_bucket,p_related_ref,p_meter_event_name,p_max_duration_seconds,p_grant_id)
$$;
revoke all on function public.portal_begin_mary_guided_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_begin_mary_guided_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) to service_role;
commit;
