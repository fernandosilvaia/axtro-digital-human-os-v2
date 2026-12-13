-- Ephemeral cluster only. No actual provider request.
begin;
set local plpgsql.check_asserts=on;
set local app.tenant_id='019f0000-0000-7000-8000-00000000fa11';
do $$
declare r text;
begin
  assert app.data_governance_catalog_complete();
  foreach r in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(r,'app.mary_pilot_permits','select,insert,update,delete,truncate');
    assert has_function_privilege(r,'public.portal_begin_mary_pilot_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7)','execute')=(r='service_role');
  end loop;
end $$;
insert into auth.users(id,email) values
  ('10000000-0000-4000-8000-00000000fa01','mary-sponsor@example.test'),
  ('10000000-0000-4000-8000-00000000fa02','mary-operator@example.test'),
  ('10000000-0000-4000-8000-00000000fa03','mary-foreign@example.test');
insert into public.tenants(id,slug,legal_name,status,home_region,default_language,default_timezone) values
  ('019f0000-0000-7000-8000-00000000fa11','mary-qa-a','Test A','active','local','pt','UTC'),
  ('019f0000-0000-7000-8000-00000000fa12','mary-qa-b','Test B','active','local','pt','UTC');
insert into public.user_tenant_memberships(user_id,tenant_id,actor_id,role) values
  ('10000000-0000-4000-8000-00000000fa01','019f0000-0000-7000-8000-00000000fa11','019f0000-0000-7000-8000-00000000fa21','tenant_admin'),
  ('10000000-0000-4000-8000-00000000fa02','019f0000-0000-7000-8000-00000000fa11','019f0000-0000-7000-8000-00000000fa22','tenant_operator'),
  ('10000000-0000-4000-8000-00000000fa03','019f0000-0000-7000-8000-00000000fa12','019f0000-0000-7000-8000-00000000fa23','tenant_admin');
insert into public.agents(tenant_id,id,name,role_type,status,disclosure_profile_id)
  values ('019f0000-0000-7000-8000-00000000fa11','019f0000-0000-7000-8000-00000000fa31','Mary','sales','active','default');
insert into public.agent_video_config(tenant_id,agent_id,tavus_persona_id,language,closer_vertical)
  values ('019f0000-0000-7000-8000-00000000fa11','019f0000-0000-7000-8000-00000000fa31','maryqa001','portuguese','life_insurance_qualification');
insert into public.agent_brain_config(tenant_id,agent_id,secret_hash)
  values ('019f0000-0000-7000-8000-00000000fa11','019f0000-0000-7000-8000-00000000fa31',app.sha256_text('mary-synthetic-brain-fixture'));
do $$
declare
  tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
  agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
  invitation constant uuid:='019f0000-0000-7000-8000-00000000fa51';
  binding constant uuid:='019f0000-0000-7000-8000-00000000fb01';
  reservation constant uuid:='019f0000-0000-7000-8000-00000000fb06';
  effect constant text:='effect:'||left(app.sha256_text(invitation::text||chr(31)||'tavus:presentation'),40);
  stop_hash constant text:=repeat('d',64);
  purposes constant text[]:=array['recording','persistent_transcription','behavioral_analysis','visual_analysis'];
  receipt jsonb;
begin
  update public.agent_video_config set tavus_replica_id='r6ae5b6efc9d' where tenant_id=tenant and agent_id=agent;
  update public.agent_brain_config set enabled=true where tenant_id=tenant and agent_id=agent;
  insert into app.mary_pilot_permits(tenant_id,agent_id,persona_id,intent_key,expires_at)
    values(tenant,agent,'maryqa001',effect,now()+interval '1 day');
  set local role service_role;
  receipt:=public.portal_admit_runtime_channel_service(binding,tenant,'019f0000-0000-7000-8000-00000000fa21',agent,
    '019f0000-0000-7000-8000-00000000fb02','019f0000-0000-7000-8000-00000000fb03','tavus_video',
    purposes,repeat('7',64),0,'019f0000-0000-7000-8000-00000000fb04',
    'portal-video-v43',repeat('e',64),'visual','pt-BR',
    jsonb_build_object('id','019f0000-0000-7000-8000-00000000fb05','subjectRef','actor:019f0000-0000-7000-8000-00000000fa21',
      'jurisdiction','global','evidenceHash',repeat('6',64),'method','click'),
    (select jsonb_agg(jsonb_build_object('id','019f0000-0000-7000-8000-00000000fb1'||n::text,
        'subjectRef','actor:019f0000-0000-7000-8000-00000000fa21','capability',purpose,
        'jurisdiction','global','evidenceHash',repeat(n::text,64),'method','click'))
      from unnest(purposes) with ordinality as entries(purpose,n)));
  assert receipt->>'outcome'='issued';
  for i in 1..7 loop
    receipt:=public.portal_begin_mary_pilot_service(reservation,'019f0000-0000-7000-8000-00000000fb07',
      case when i=1 then '019f0000-0000-7000-8000-00000000fa12'::uuid else tenant end,
      case when i=2 then tenant else agent end,
      case when i=3 then effect||'1' else effect end,'tavus','tavus_conversation','tavus_video_daily',
      'portal-presentation','axtro_conversation_overage',case when i=4 then 121 else 120 end,
      case when i=5 then agent else binding end);
    if i=6 then
      assert receipt->>'outcome'='reserved' and receipt->>'maxDurationSeconds'='120', receipt::text;
    else
      assert receipt->>'outcome'='capped', receipt::text;
    end if;
  end loop;
  reset role;
  assert not exists(select 1 from public.portal_billing_exemptions where exempt_tenant=tenant);
  assert (select count(*)=1 from public.provider_effect_reservations where tenant_id=tenant and agent_id=agent);
  assert (select consumed_at is not null from app.mary_pilot_permits where tenant_id=tenant and agent_id=agent);
  assert (public.portal_bind_tavus_webhook_capability_service(reservation,repeat('a',64))->>'acquired')::boolean;
  assert public.portal_mark_provider_effect_unknown_service(reservation,'provider_rejected');
  update app.mary_pilot_permits set replaces_id=reservation,intent_key='effect:'||repeat('b',40),
    consumed_at=null where tenant_id=tenant and agent_id=agent;
  for i in 1..4 loop
    if i=2 then
      assert public.portal_reconcile_provider_effect_service('019f0000-0000-7000-8000-00000000fb22',reservation,
        'reconciliation_absent','tavus:synthetic:verified-absence');
    end if;
    if i=4 then
      update app.mary_pilot_permits set replaces_id=reservation,intent_key='effect:'||repeat('c',40),
        consumed_at=null where tenant_id=tenant and agent_id=agent;
    end if;
    receipt:=public.portal_begin_mary_pilot_service('019f0000-0000-7000-8000-00000000fb23',
      '019f0000-0000-7000-8000-00000000fb24',tenant,agent,'effect:'||repeat(case when i=4 then 'c' else 'b' end,40),
      'tavus','tavus_conversation','tavus_video_daily','portal-presentation','axtro_conversation_overage',120,binding);
    assert receipt->>'outcome'=(case when i=2 then 'reserved' else 'capped' end), receipt::text;
  end loop;
  assert not exists(select 1 from public.portal_billing_exemptions where exempt_tenant=tenant);
  assert (select count(*)=2 from public.provider_effect_reservations where tenant_id=tenant and agent_id=agent);
end $$;
rollback;
