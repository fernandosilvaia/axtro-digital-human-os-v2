-- ADR-054. One explicit, in-room request for a licensed review. No sales tool or contact grant.
begin;
alter table app.mary_video_invitations add column review_receipt jsonb
  check (review_receipt is null or (accepted_at is not null and review_receipt->>'status'='succeeded'
    and review_receipt->>'tenant_id'=tenant_id::text and review_receipt->>'intent_id'=id::text));

create function public.mary_request_review_service(
  p_stop_hash text, p_tenant app.uuid_v7, p_agent app.uuid_v7, p_execution app.uuid_v7
) returns jsonb language plpgsql security definer set search_path='' as $$
declare i app.mary_video_invitations%rowtype; receipt jsonb;
  prior_scope text:=current_setting('app.tenant_id',true);
  started timestamptz:=clock_timestamp();
begin
  if p_execution is null or p_stop_hash is null or p_stop_hash !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into i from app.mary_video_invitations
    where tenant_id=p_tenant and agent_id=p_agent and stop_hash=p_stop_hash and accepted_at is not null
    for update;
  if not found or i.stop_claimed_at is not null or i.accepted_at<=clock_timestamp()-interval '10 minutes'
    or app.mary_eligible_persona(i.tenant_id,i.agent_id,i.sponsor_actor_id) is distinct from i.persona_id
    then return null; end if;
  if i.review_receipt is not null then return i.review_receipt; end if;
  if not exists (
    select 1 from public.provider_effect_reservations r
    join public.portal_runtime_provider_channel_receipts c on c.tenant_id=r.tenant_id
      and c.reservation_id=r.id and c.provider_id=r.provider_id and c.provider_ref=r.provider_ref
    join public.portal_runtime_channel_bindings b on b.tenant_id=c.tenant_id
      and b.id=c.binding_id and b.agent_id=r.agent_id and b.actor_id=i.sponsor_actor_id
    join public.consent_evidence e on e.tenant_id=b.tenant_id and e.session_id=b.session_id
      and e.id=b.essential_consent_id and e.subject_ref='life-guest:'||i.id::text
    join public.disclosure_records d on d.tenant_id=b.tenant_id and d.session_id=b.session_id
      and d.id=b.disclosure_id and d.version='mary-life-pt-v1' and d.content_hash=i.disclosure_hash
    where r.tenant_id=i.tenant_id and r.agent_id=i.agent_id and r.provider_id='tavus'
      and r.state='committed' and b.channel_kind='tavus_video' and r.related_ref=i.id::text
      and r.idempotency_key='effect:'||left(app.sha256_text(i.id::text||chr(31)||'tavus:mary-life'),40)
  ) then return null; end if;
  receipt:=jsonb_build_object('schema_version','2.0.0','execution_id',p_execution,'intent_id',i.id,
    'tenant_id',i.tenant_id,'status','succeeded','provider_id','mary-licensed-review','attempt',1,
    'result_json','{"requested":true}','error',null,'effect_hash',app.sha256_text('mary-review:v1:'||i.id::text),
    'started_at',started,'completed_at',clock_timestamp());
  perform set_config('app.tenant_id',i.tenant_id::text,true);
  update app.mary_video_invitations set review_receipt=receipt where tenant_id=i.tenant_id and id=i.id;
  if not found then raise exception 'review not persisted'; end if;
  perform set_config('app.tenant_id',coalesce(prior_scope,''),true);
  return receipt;
end $$;
revoke all on function public.mary_request_review_service(text,app.uuid_v7,app.uuid_v7,app.uuid_v7) from public,anon,authenticated;
grant execute on function public.mary_request_review_service(text,app.uuid_v7,app.uuid_v7,app.uuid_v7) to service_role;

create function public.mary_my_reviews() returns table(invitation_id uuid, starts_at timestamptz, requested_at timestamptz)
language sql stable security definer set search_path='' as $$
  select i.id::uuid,i.starts_at,(i.review_receipt->>'completed_at')::timestamptz
    from app.mary_video_invitations i
    join public.user_tenant_memberships m on m.tenant_id=i.tenant_id and m.actor_id=i.sponsor_actor_id
    join public.tenants t on t.id=i.tenant_id and t.status in ('active','trial') and t.data_governance_state='open'
    where m.user_id=auth.uid() and m.role='tenant_admin' and i.review_receipt is not null
      and i.starts_at>=now()-interval '24 hours'
    order by 3 desc limit 60
$$;
revoke all on function public.mary_my_reviews() from public,anon,service_role;
grant execute on function public.mary_my_reviews() to authenticated;
commit;
