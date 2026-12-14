-- ADR-063. Preserve both failed provider effects and the consumed guided permit.
begin;
alter table app.mary_pilot_permits
  add column native_intent_key text unique,
  add column native_pal_id text,
  add column native_issued_at timestamptz,
  add column native_expires_at timestamptz,
  add column native_consumed_at timestamptz,
  add constraint mary_native_scope check (
    (num_nonnulls(native_intent_key,native_pal_id,native_issued_at,native_expires_at,native_consumed_at)=0)
    or (num_nonnulls(native_intent_key,native_pal_id,native_issued_at,native_expires_at)=4
      and consumed_at is not null and guided_lookup_hash is not null and replaces_id is not null
      and native_intent_key ~ '^effect:[a-f0-9]{40}$' and native_intent_key<>intent_key
      and native_pal_id ~ '^p[a-f0-9]{11}$' and native_pal_id<>persona_id
      and native_issued_at>=consumed_at and native_expires_at>native_issued_at
      and native_expires_at<=native_issued_at+interval '168 hours'
      and (native_consumed_at is null or native_consumed_at between native_issued_at and native_expires_at)));

create function public.portal_mary_native_status_service(
  p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,p_idempotency_key text,p_pal_id text
) returns text language sql volatile security definer set search_path='' as $$
  select case when p.native_consumed_at is not null then 'used'
    when clock_timestamp()>=p.native_issued_at and clock_timestamp()<p.native_expires_at
    and public.portal_mary_guided_incident_service(p.tenant_id,p.agent_id,p.intent_key,p.persona_id,p.guided_lookup_hash)
    and not exists(select 1 from public.tenant_subscriptions where tenant_id=p.tenant_id)
    and not exists(select 1 from public.portal_billing_exemptions where exempt_tenant=p.tenant_id)
    and (select count(*)=2 and bool_and((
      (r.id=p.replaces_id or r.idempotency_key=p.intent_key) and r.idempotency_key<>p.native_intent_key
      and r.state='released' and r.provider_id='tavus' and r.effect_kind='tavus_conversation'
      and r.failure_code='provider_rejected' and r.related_ref='portal-presentation' and r.max_duration_seconds=120
      and r.provider_ref is null and r.provider_url is null and r.release_evidence='reconciliation_absent'
      and r.tavus_webhook_capability_revoked_at is not null
      and exists(select 1 from public.provider_effect_reconciliation_receipts x where x.tenant_id=r.tenant_id
        and x.reservation_id=r.id and x.evidence=r.release_evidence)
      and not exists(select 1 from public.cost_events c where c.tenant_id=r.tenant_id and c.id=r.cost_event_id)
      ) is true) from public.provider_effect_reservations r where r.tenant_id=p.tenant_id and r.agent_id=p.agent_id)
    then 'ready' end
  from app.mary_pilot_permits p where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id
    and p.native_intent_key=p_idempotency_key and p.native_pal_id=p_pal_id
$$;
revoke all on function public.portal_mary_native_status_service(app.uuid_v7,app.uuid_v7,text,text) from public,anon,authenticated;
grant execute on function public.portal_mary_native_status_service(app.uuid_v7,app.uuid_v7,text,text) to service_role;

create function public.portal_begin_mary_native_service(p_pal_id text,
  p_reservation_id app.uuid_v7,p_cost_event_id app.uuid_v7,p_tenant_id app.uuid_v7,p_agent_id app.uuid_v7,
  p_idempotency_key text,p_provider_id text,p_effect_kind text,p_cap_bucket text,p_related_ref text,
  p_meter_event_name text,p_max_duration_seconds integer,p_grant_id app.uuid_v7
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  result jsonb;
  denied constant jsonb := '{"outcome":"capped","bucket":"pilot"}';
  reason_code constant text := 'Mary one-shot internal reservation';
begin
  if row(p_provider_id,p_effect_kind,p_cap_bucket,p_related_ref,p_max_duration_seconds)
    is distinct from row('tavus'::text,'tavus_conversation'::text,'tavus_video_daily'::text,'portal-presentation'::text,120)
    or p_tenant_id is null or p_agent_id is null then return denied; end if;

  perform pg_advisory_xact_lock(app.data_governance_tenant_lock_key(p_tenant_id));
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text,0));
  perform 1 from app.mary_pilot_permits p
    join public.tenants t on t.id=p.tenant_id and t.status='active' and t.data_governance_state='open'
    join public.agents a on a.tenant_id=p.tenant_id and a.id=p.agent_id
    join public.agent_video_config v on v.tenant_id=p.tenant_id and v.agent_id=p.agent_id
    join public.agent_brain_config c on c.tenant_id=p.tenant_id and c.agent_id=p.agent_id
    join public.portal_runtime_channel_bindings b on b.tenant_id=p.tenant_id and b.agent_id=p.agent_id
    join public.user_tenant_memberships m on m.tenant_id=p.tenant_id and m.actor_id=b.actor_id
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id
      and p.native_intent_key=p_idempotency_key and p.native_pal_id=p_pal_id
      and p.native_consumed_at is null and p.native_expires_at>clock_timestamp()
      and a.name='Mary' and a.status='active' and a.role_type='sales' and c.enabled
      and v.tavus_persona_id=p.persona_id and v.tavus_replica_id='r6ae5b6efc9d'
      and v.closer_vertical='life_insurance_qualification' and v.language='portuguese'
      and b.id=p_grant_id and b.channel_kind='tavus_video' and b.state='issued'
      and b.expires_at>clock_timestamp() and m.role='tenant_admin'
      and b.issued_at>=p.native_issued_at
    for update of p;
  if not found or public.portal_mary_native_status_service(p_tenant_id,p_agent_id,p_idempotency_key,p_pal_id)
    is distinct from 'ready' then return denied; end if;

  -- This row cannot be seen by concurrent transactions. Any exception rolls it back.
  insert into public.portal_billing_exemptions(exempt_tenant,reason) values(p_tenant_id,reason_code);
  result := public.portal_begin_provider_effect_service(p_reservation_id,p_cost_event_id,p_tenant_id,p_agent_id,
    p_idempotency_key,p_provider_id,p_effect_kind,p_cap_bucket,p_related_ref,p_meter_event_name,120);
  delete from public.portal_billing_exemptions where exempt_tenant=p_tenant_id and reason=reason_code;
  if not found then raise exception 'internal reservation cleanup failed'; end if;
  if result->>'outcome'='reserved' then
    update app.mary_pilot_permits set native_consumed_at=clock_timestamp()
      where tenant_id=p_tenant_id and agent_id=p_agent_id and native_consumed_at is null;
    if not found then raise exception 'pilot authorization conflict'; end if;
  end if;
  return result;
end $$;
revoke all on function public.portal_begin_mary_native_service(text,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.portal_begin_mary_native_service(text,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7) to service_role;
commit;
