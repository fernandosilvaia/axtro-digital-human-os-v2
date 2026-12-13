-- ADR-056. No media, transcript, or behavioral label is accepted or returned.
begin;
-- The primary key only covers tenant and evidence ID. Never scan an entire tenant on each turn.
create index consent_evidence_session_purpose_idx on public.consent_evidence(tenant_id,session_id,consent_type);

create function public.portal_mary_visual_consent_service(
  p_tenant_id app.uuid_v7, p_agent_id app.uuid_v7, p_idempotency_key text,
  p_session_id app.uuid_v7, p_revoke boolean,
  p_visual_revocation_id app.uuid_v7 default null, p_behavioral_revocation_id app.uuid_v7 default null
) returns boolean language plpgsql security definer set search_path='' set app.tenant_id='' set lock_timeout='2s' as $$
declare
  subject text;
  version_id text;
  admitted_at timestamptz;
  allowed boolean;
  purposes constant text[] := array['visual_analysis','behavioral_analysis'];
begin
  if p_tenant_id is null or p_session_id is null or p_revoke is null then return false; end if;
  perform set_config('app.tenant_id',p_tenant_id::text,true);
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
  if not found then return false; end if;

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
    return false;
  end if;
  if allowed is not true then return false; end if;

  -- Fail closed on missing, duplicated, conflicting or expired evidence.
  return (select count(*)=3 and count(distinct e.consent_type)=3
    and bool_and(e.subject_ref=subject and e.status='granted' and e.revoked_at is null
      and e.disclosure_version=version_id and e.method='click'
      and e.purpose=case when e.consent_type='essential_processing' then 'runtime_channel_admission' else e.consent_type end
      and e.captured_at=admitted_at and e.captured_at<=clock_timestamp()
      and (e.expires_at is null or e.expires_at>clock_timestamp()))
    from public.consent_evidence e where e.tenant_id=p_tenant_id and e.session_id=p_session_id
      and (e.consent_type=any(purposes) or e.consent_type='essential_processing'));
end $$;
revoke all on function public.portal_mary_visual_consent_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7,boolean,app.uuid_v7,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_mary_visual_consent_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7,boolean,app.uuid_v7,app.uuid_v7) to service_role;
commit;
