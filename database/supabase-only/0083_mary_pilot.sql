-- ADR-055. Operator-issued authorization for a single internal presentation.
-- No dependency on appointment or customer data. Never grant a tenant-wide plan.
begin;
create table app.mary_pilot_permits (
  tenant_id app.uuid_v7 not null,
  agent_id app.uuid_v7 not null,
  persona_id text not null check (persona_id ~ '^[a-z0-9]{6,64}$'),
  intent_key text not null check (intent_key ~ '^effect:[a-f0-9]{40}$'),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at <= issued_at + interval '7 days'),
  consumed_at timestamptz,
  primary key (tenant_id,agent_id),
  foreign key (tenant_id,agent_id) references public.agents(tenant_id,id) on delete restrict
);
alter table app.mary_pilot_permits enable row level security;
alter table app.mary_pilot_permits force row level security;
revoke all on app.mary_pilot_permits from public,anon,authenticated,service_role;

create trigger data_governance_write_fence before insert or update or delete on app.mary_pilot_permits
  for each row execute function app.enforce_data_governance_write_fence();

-- Remove this short-lived operational permit before closing the tenant.
create function app.mary_pilot_purge() returns trigger
language plpgsql security definer set search_path='' as $$
declare prior_scope text:=current_setting('app.tenant_id',true);
begin
  perform set_config('app.tenant_id',old.id::text,true);
  delete from app.mary_pilot_permits where tenant_id=old.id;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return new;
end $$;
revoke all on function app.mary_pilot_purge() from public,anon,authenticated,service_role;
create trigger mary_pilot_purge before update of data_governance_state on public.tenants
  for each row when (old.data_governance_state='open' and new.data_governance_state<>'open')
  execute function app.mary_pilot_purge();

create function public.portal_begin_mary_pilot_service(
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
    where p.tenant_id=p_tenant_id and p.agent_id=p_agent_id and p.intent_key=p_idempotency_key
      and p.consumed_at is null and p.expires_at>clock_timestamp()
      and a.name='Mary' and a.status='active' and a.role_type='sales' and c.enabled
      and v.tavus_persona_id=p.persona_id and v.tavus_replica_id='r6ae5b6efc9d'
      and v.closer_vertical='life_insurance_qualification' and v.language='portuguese'
      and b.id=p_grant_id and b.channel_kind='tavus_video' and b.state='issued'
      and b.expires_at>clock_timestamp() and m.role='tenant_admin'
    for update of p;
  if not found or exists(select 1 from public.tenant_subscriptions where tenant_id=p_tenant_id)
    or exists(select 1 from public.portal_billing_exemptions where exempt_tenant=p_tenant_id)
    or exists(select 1 from public.provider_effect_reservations where tenant_id=p_tenant_id and agent_id=p_agent_id)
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
