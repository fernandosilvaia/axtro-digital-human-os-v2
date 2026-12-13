-- ADR-056. No media, transcript, or behavioral label is accepted or returned.
begin;
-- The primary key only covers tenant and evidence ID. Never scan an entire tenant on each turn.
create index consent_evidence_session_purpose_idx on public.consent_evidence(tenant_id,session_id,consent_type);

create function public.portal_mary_visual_consent_service(
  p_tenant_id app.uuid_v7, p_agent_id app.uuid_v7, p_idempotency_key text,
  p_session_id app.uuid_v7, p_revoke boolean,
  p_visual_revocation_id app.uuid_v7 default null, p_behavioral_revocation_id app.uuid_v7 default null
) returns boolean language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare
  prior_scope text:=current_setting('app.tenant_id',true);
  decision boolean:=false;
  subject text;
  version_id text;
  admitted_at timestamptz;
  allowed boolean;
  purposes constant text[] := array['visual_analysis','behavioral_analysis'];
begin
  if p_tenant_id is null or p_session_id is null or p_revoke is null then return false; end if;
  perform set_config('app.tenant_id',p_tenant_id::text,true);
  -- Hosted roles cannot declare SET app.tenant_id on a function. Restore caller scope
  -- at the single normal exit. On an exception PostgreSQL rolls back the local setting.
  <<check_scope>>
  begin
    if p_revoke then
      perform pg_advisory_xact_lock(app.data_governance_tenant_lock_key(p_tenant_id));
    end if;
    -- Serialize withdrawal and subsequent reads against admission for this session.
    perform pg_advisory_xact_lock(hashtextextended('runtime-admission-session:'||p_session_id::text,0));

    -- 0043 records delivery and a separate affirmative click for each purpose.
    -- Its sessions remain ready during media. Use the dispatch clock, not grant expiry.
    select e.subject_ref,d.version,d.delivered_at,
      (s.status in ('ready','active') and s.active_presenter_id=b.presenter_id
        and s.disclosure_status='delivered' and s.consent_status='granted'
        and b.state='issued' and b.capabilities @> purposes
        and r.state='committed' and r.tavus_webhook_capability_revoked_at is null
        and r.provider_dispatched_at<=clock_timestamp()
        and r.provider_dispatched_at+interval '120 seconds'>clock_timestamp()
        and t.status='active' and p.expires_at>clock_timestamp()
        and a.status='active' and a.name='Mary' and c.enabled
        and v.tavus_persona_id=p.persona_id and v.closer_vertical='life_insurance_qualification'
        and not app.portal_runtime_switch_disabled(p_tenant_id,p_agent_id,'tavus_video','provider_dispatch'))
      into subject,version_id,admitted_at,allowed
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
      and p.consumed_at is not null and s.id=p_session_id;
    if not found then exit check_scope; end if;

    if p_revoke then
      -- Keep the original grants intact. Even a late withdrawal after hangup is valid.
      if p_visual_revocation_id is null or p_behavioral_revocation_id is null
         or p_visual_revocation_id=p_behavioral_revocation_id then
        raise exception 'distinct withdrawal ids required' using errcode='22023';
      end if;
      insert into public.consent_evidence(tenant_id,id,session_id,subject_ref,consent_type,purpose,status,
        method,jurisdiction,disclosure_version,evidence_hash,captured_at,revoked_at)
      select distinct on (e.consent_type) p_tenant_id,
        case when e.consent_type='visual_analysis' then p_visual_revocation_id else p_behavioral_revocation_id end,
        p_session_id,subject,e.consent_type,e.purpose,'revoked','spoken',e.jurisdiction,version_id,
        app.sha256_text('mary-withdrawal:'||e.id::text||':'||e.evidence_hash),statement_timestamp(),statement_timestamp()
      from public.consent_evidence e
      where e.tenant_id=p_tenant_id and e.session_id=p_session_id and e.subject_ref=subject
        and e.consent_type=any(purposes) and e.purpose=e.consent_type and e.status='granted'
        and not exists(select 1 from public.consent_evidence x
          where x.tenant_id=e.tenant_id and x.session_id=e.session_id and x.subject_ref=e.subject_ref
            and x.consent_type=e.consent_type and x.status='revoked')
      order by e.consent_type,e.captured_at desc,e.id;
      exit check_scope;
    end if;
    if allowed is not true then exit check_scope; end if;

    -- Fail closed on missing, duplicated, conflicting or expired evidence.
    decision := (select count(*)=3 and count(distinct e.consent_type)=3
      and bool_and(e.subject_ref=subject and e.status='granted' and e.revoked_at is null
        and e.disclosure_version=version_id and e.method='click'
        and e.purpose=case when e.consent_type='essential_processing' then 'runtime_channel_admission' else e.consent_type end
        and e.captured_at=admitted_at and e.captured_at<=clock_timestamp()
        and (e.expires_at is null or e.expires_at>clock_timestamp()))
      from public.consent_evidence e where e.tenant_id=p_tenant_id and e.session_id=p_session_id
        and (e.consent_type=any(purposes) or e.consent_type='essential_processing'));
  end check_scope;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return coalesce(decision,false);
end $$;
revoke all on function public.portal_mary_visual_consent_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7,boolean,app.uuid_v7,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_mary_visual_consent_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7,boolean,app.uuid_v7,app.uuid_v7) to service_role;

-- No global counters or provider details cross the tenant boundary.
create function public.portal_mary_generation_ready_service(p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7)
returns boolean language sql security definer set search_path='' as $$
  select exists(
    select 1 from app.mary_pilot_permits p
    join public.agent_brain_config c on c.tenant_id=p.tenant_id and c.agent_id=p.agent_id and c.enabled
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id
      and p.consumed_at is null and p.expires_at>clock_timestamp()
  ) and not exists(
    select 1 from public.ai_usage_reservations
    where tenant_id=p_tenant_id and (state in ('provider_in_flight','unknown')
      or (state='reserved' and created_at>=now()-interval '10 minutes'))
  )
  -- 0074 daily bucket. Allow headroom for one lookup and one generation (AI_USAGE_LIMITS).
  and 1000+20000+512
    + (select coalesce(sum(c.quantity),0) from public.cost_events c
       left join public.ai_usage_reservations r on r.tenant_id=c.tenant_id and r.cost_event_id=c.id
       where c.tenant_id=p_tenant_id and c.occurred_at>=date_trunc('day',now(),'UTC')
         and ((r.id is null and c.unit_type='token') or r.state='committed'))
    + (select coalesce(sum(max_input_tokens+max_output_tokens),0) from public.ai_usage_reservations
       where tenant_id=p_tenant_id and state='reserved' and created_at>=date_trunc('day',now(),'UTC'))
    <=500000
$$;
revoke all on function public.portal_mary_generation_ready_service(app.uuid_v7,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_mary_generation_ready_service(app.uuid_v7,app.uuid_v7) to service_role;

-- Preserve 0084. Recheck after taking the same tenant lock as 0074, before any effect.
create or replace function public.portal_begin_mary_pilot_service(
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
  if public.portal_mary_generation_ready_service(p_tenant_id,p_agent_id) is not true then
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
revoke all on function public.portal_begin_mary_pilot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_begin_mary_pilot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) to service_role;
commit;
