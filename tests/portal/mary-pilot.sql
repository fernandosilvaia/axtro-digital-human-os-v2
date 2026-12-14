-- Ephemeral cluster only. No actual provider request.
begin;
set local plpgsql.check_asserts=on;
set local app.tenant_id='019f0000-0000-7000-8000-00000000fa11';
do $$
declare r text;
begin
  assert app.data_governance_catalog_complete();
  foreach r in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(r,'public.portal_mary_generation_ready_service(app.uuid_v7,app.uuid_v7)','execute')=(r='service_role');
    assert has_function_privilege(r,'public.portal_mary_turn_mode_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7)','execute')=(r='service_role');
    assert has_function_privilege(r,'public.portal_mary_guided_incident_service(app.uuid_v7,app.uuid_v7,text,text,text)','execute')=(r='service_role');
    assert has_function_privilege(r,'public.portal_mary_guided_ready_service(app.uuid_v7,app.uuid_v7,text,text,text)','execute')=(r='service_role');
    assert has_function_privilege(r,'public.portal_mary_used_mode_service(app.uuid_v7,app.uuid_v7,text)','execute')=(r='service_role');
    assert not has_function_privilege(r,'app.reserve_mary_video(boolean,app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7)','execute');
    assert has_function_privilege(r,'public.portal_begin_mary_guided_service(app.uuid_v7,app.uuid_v7,app.uuid_v7,app.uuid_v7,text,text,text,text,text,text,integer,app.uuid_v7)','execute')=(r='service_role');
    assert not has_table_privilege(r,'app.mary_pilot_permits','select,insert,update,delete,truncate');
    assert has_function_privilege(r,'public.portal_mary_visual_consent_service(app.uuid_v7,app.uuid_v7,text,app.uuid_v7,boolean,app.uuid_v7,app.uuid_v7)','execute')=(r='service_role');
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
  assert public.portal_mary_generation_ready_service(tenant,agent);
  assert not public.portal_mary_generation_ready_service('019f0000-0000-7000-8000-00000000fa12',agent);
  assert not public.portal_mary_generation_ready_service(tenant,tenant);
  -- A concurrent dispatch after preflight must not spend the permit.
  for pending in 1..4 loop
    begin
      reset role;
      insert into public.ai_usage_reservations(id,cost_event_id,tenant_id,agent_id,idempotency_key,operation,state,
        max_input_tokens,max_output_tokens,max_cost_usd,provider_request_ref,failure_code,provider_dispatched_at,created_at)
      values('019f0000-0000-7000-8000-00000000fc61','019f0000-0000-7000-8000-00000000fc62',tenant,agent,
        'qa-mary-admission-86','knowledge_query_embedding',case pending when 1 then 'unknown' when 2 then 'provider_in_flight' else 'reserved' end,
        case when pending=4 then 478489 else 1000 end,0,0.001,'ppr_testreview86',case when pending=1 then 'provider_rejected' end,
        case when pending<3 then now() end,case when pending=4 then date_trunc('day',now(),'UTC') else now() end);
      set local role service_role;
      assert not public.portal_mary_generation_ready_service(tenant,agent);
      receipt:=public.portal_begin_mary_pilot_service(reservation,'019f0000-0000-7000-8000-00000000fb07',
        tenant,agent,effect,'tavus','tavus_conversation','tavus_video_daily','portal-presentation',
        'axtro_conversation_overage',120,binding);
      assert receipt->>'outcome'='capped', receipt::text;
      reset role;
      assert (select consumed_at is null from app.mary_pilot_permits where tenant_id=tenant and agent_id=agent);
      assert not exists(select 1 from public.provider_effect_reservations where tenant_id=tenant and agent_id=agent);
      raise sqlstate 'T8605';
    exception when sqlstate 'T8605' then null;
    end;
  end loop;
  assert public.portal_mary_generation_ready_service(tenant,agent);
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
  -- 0086. Isolate a successful simulated dispatch from the historical rejected fixture.
  declare
    pilot_session constant uuid:='019f0000-0000-7000-8000-00000000fb02';
    withdrawal1 constant uuid:='019f0000-0000-7000-8000-00000000fc91';
    withdrawal2 constant uuid:='019f0000-0000-7000-8000-00000000fc92';
  begin
    set local role service_role;
    assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
    assert public.portal_consume_runtime_channel_grant_service(binding,repeat('7',64),'tavus')->>'outcome'='acquired';
    assert (public.portal_commit_provider_effect_service(reservation,'tavus-synthetic','https://tavus.daily.co/synthetic',null)->>'committed')::boolean;
    assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
    assert public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-00000000fc90',
      binding,reservation,'tavus','tavus-synthetic','https://tavus.daily.co/synthetic');
    assert not public.portal_mary_visual_consent_service('019f0000-0000-7000-8000-00000000fa12',agent,effect,pilot_session,true,withdrawal1,withdrawal2);
    assert current_setting('app.tenant_id')=tenant::text;
    assert not public.portal_mary_visual_consent_service(tenant,tenant,effect,pilot_session,false);
    assert not public.portal_mary_visual_consent_service(tenant,agent,effect||'0',pilot_session,false);
    assert not public.portal_mary_visual_consent_service(tenant,agent,effect,binding,false);
    assert public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
    assert public.portal_mary_turn_mode_service(tenant,agent,effect,pilot_session)='generation';
    assert public.portal_mary_turn_mode_service(tenant,agent,effect,agent) is null;
    reset role;
    begin
      update public.provider_effect_reservations set tavus_webhook_capability_revoked_at=clock_timestamp()
        where tenant_id=tenant and id=reservation;
      assert public.portal_mary_turn_mode_service(tenant,agent,effect,pilot_session) is null;
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    begin
      update public.provider_effect_reservations set provider_dispatched_at=now()-interval '121 seconds',
        tavus_webhook_capability_expires_at=now()+interval '899 seconds'
        where tenant_id=tenant and id=reservation;
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
      assert public.portal_mary_turn_mode_service(tenant,agent,effect,pilot_session) is null;
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    begin
      insert into public.consent_evidence(tenant_id,id,session_id,subject_ref,consent_type,purpose,status,
        method,jurisdiction,disclosure_version,evidence_hash,captured_at,expires_at)
      select tenant_id,withdrawal1,session_id,subject_ref,consent_type,purpose,'expired',method,jurisdiction,
        disclosure_version,evidence_hash,captured_at,now() from public.consent_evidence
        where tenant_id=tenant and session_id=pilot_session and consent_type='visual_analysis';
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    begin
      update app.mary_pilot_permits set expires_at=now()-interval '1 second' where tenant_id=tenant;
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    begin
      update public.sessions set active_presenter_id=null where tenant_id=tenant and id=pilot_session;
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    begin
      update public.sessions set status='completed' where tenant_id=tenant and id=pilot_session;
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,true,withdrawal1,withdrawal2);
      assert (select count(*)=2 from public.consent_evidence where tenant_id=tenant and session_id=pilot_session and status='revoked');
      raise sqlstate 'T8601';
    exception when sqlstate 'T8601' then null;
    end;
    set local role service_role;
    assert public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
    for i in 1..2 loop
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,true,withdrawal1,withdrawal2);
      assert not public.portal_mary_visual_consent_service(tenant,agent,effect,pilot_session,false);
    end loop;
    reset role;
    assert (select count(*)=2 and count(distinct consent_type)=2 and bool_and(revoked_at is not null and consent_type in ('visual_analysis','behavioral_analysis'))
      from public.consent_evidence where tenant_id=tenant and session_id=pilot_session and status='revoked');
    assert (select count(*)=5 from public.consent_evidence where tenant_id=tenant and session_id=pilot_session and status='granted');
    raise sqlstate 'T8602';
  exception when sqlstate 'T8602' then null;
  end;
  assert public.portal_mark_provider_effect_unknown_service(reservation,'provider_rejected');
  update app.mary_pilot_permits set replaces_id=reservation,intent_key='effect:'||repeat('b',40),
    consumed_at=null where tenant_id=tenant and agent_id=agent;
  for i in 1..4 loop
    if i=2 then
      assert public.portal_reconcile_provider_effect_service('019f0000-0000-7000-8000-00000000fb22',reservation,
        'reconciliation_absent','tavus:synthetic:verified-absence');
    end if;
    if i=2 then
      declare
        cmd constant text:='effect:'||repeat('b',40);
        hash_id constant text:=app.sha256_text('019f0000-0000-7000-8000-00000000fc81');
      begin
        -- Roll this rehearsal back, including any unrelated synthetic fixture rows.
        insert into public.ai_usage_reservations(id,cost_event_id,tenant_id,agent_id,idempotency_key,operation,state,
          max_input_tokens,max_output_tokens,max_cost_usd,provider_request_ref,failure_code,provider_dispatched_at)
        values('019f0000-0000-7000-8000-00000000fc81','019f0000-0000-7000-8000-00000000fc82',tenant,agent,
          'qa-mary-embedding-87','knowledge_query_embedding','unknown',1000,0,0.001,'ppr_testreview87','provider_rejected',clock_timestamp());
        assert not public.portal_mary_guided_ready_service(tenant,agent,cmd,'maryqa001',hash_id);
        update app.mary_pilot_permits set guided_lookup_hash=hash_id,issued_at=clock_timestamp()
          where tenant_id=tenant and agent_id=agent;
        update public.portal_runtime_channel_bindings set issued_at=clock_timestamp() where id=binding;
        -- Other synthetic tenants already have unresolved reservations.
        assert not public.portal_mary_guided_ready_service(tenant,agent,cmd,'maryqa001',hash_id);
        if current_database() !~ '^axtro_portal_[0-9]+_[0-9]+$' then raise exception 'require ephemeral cluster'; end if;
        delete from public.ai_usage_reservations where tenant_id<>tenant and state in ('reserved','unknown','provider_in_flight');
        assert public.portal_mary_guided_ready_service(tenant,agent,cmd,'maryqa001',hash_id), public.portal_ai_usage_reconciliation_backlog_service()::text;
        assert not public.portal_mary_guided_ready_service(agent,tenant,cmd,'maryqa001',hash_id);
        assert not public.portal_mary_guided_ready_service(tenant,agent,effect,'maryqa001',hash_id);
        assert not public.portal_mary_guided_ready_service(tenant,agent,cmd,'other',hash_id);
        assert not public.portal_mary_guided_ready_service(tenant,agent,cmd,'maryqa001',repeat('0',64));
        assert not public.portal_mary_generation_ready_service(tenant,agent);
        assert public.portal_mary_used_mode_service(tenant,agent,cmd) is null;
        for j in 1..3 loop
          receipt:=public.portal_begin_mary_guided_service('019f0000-0000-7000-8000-00000000fb23',
            '019f0000-0000-7000-8000-00000000fb24',tenant,agent,cmd,'tavus','tavus_conversation','tavus_video_daily',
            'portal-presentation','axtro_conversation_overage',case when j=1 then 121 else 120 end,binding);
          assert receipt->>'outcome'=(case when j=2 then 'reserved' else 'capped' end), receipt::text;
        end loop;
        assert public.portal_mary_used_mode_service(tenant,agent,cmd)='guided';
        assert public.portal_mary_guided_incident_service(tenant,agent,cmd,'maryqa001',hash_id);
        assert public.portal_mary_used_mode_service(agent,tenant,cmd) is null;
        assert not public.portal_mary_guided_ready_service(tenant,agent,cmd,'maryqa001',hash_id);
        receipt:=public.portal_begin_ai_usage_reservation_service('019f0000-0000-7000-8000-00000000fc83',
          '019f0000-0000-7000-8000-00000000fc84',tenant,agent,null,'qa-guided-no-ai','brain_generation',20000,512,0.05);
        assert receipt->>'outcome'='blocked_unknown';
        assert (select state='unknown' from public.ai_usage_reservations where tenant_id=tenant and id='019f0000-0000-7000-8000-00000000fc81');
        set local role service_role;
        assert (public.portal_bind_tavus_webhook_capability_service('019f0000-0000-7000-8000-00000000fb23',repeat('c',64))->>'acquired')::boolean;
        declare
          native_key constant text:='effect:'||repeat('e',40);
          pal constant text:='p11111111111';
        begin
          reset role;
          update app.mary_pilot_permits set native_intent_key=native_key,native_pal_id=pal,
            native_issued_at=clock_timestamp(),native_expires_at=clock_timestamp()+interval '1 hour'
            where tenant_id=tenant and agent_id=agent;
          assert public.portal_mary_native_status_service(tenant,agent,native_key,pal) is null;
          assert public.portal_mark_provider_effect_unknown_service('019f0000-0000-7000-8000-00000000fb23','provider_rejected');
          assert public.portal_reconcile_provider_effect_service('019f0000-0000-7000-8000-00000000fb89',
            '019f0000-0000-7000-8000-00000000fb23','reconciliation_absent','tavus:synthetic:second-absence');
          assert public.portal_mary_native_status_service(agent,tenant,native_key,pal) is null;
          assert public.portal_mary_native_status_service(tenant,agent,cmd,pal) is null;
          assert public.portal_mary_native_status_service(tenant,agent,native_key,'p22222222222') is null;
          assert public.portal_mary_native_status_service(tenant,agent,native_key,pal)='ready';
          for k in 1..4 loop
            if k=2 then
              update public.portal_runtime_channel_bindings set issued_at=clock_timestamp() where id=binding;
              set local role service_role;
            end if;
            receipt:=public.portal_begin_mary_native_service(pal,'019f0000-0000-7000-8000-00000000fb85',
              '019f0000-0000-7000-8000-00000000fb86',tenant,agent,native_key,'tavus','tavus_conversation','tavus_video_daily',
              'portal-presentation','axtro_conversation_overage',case when k=2 then 121 else 120 end,binding);
            assert receipt->>'outcome'=(case when k=3 then 'reserved' else 'capped' end),receipt::text;
          end loop;
          assert public.portal_mary_native_status_service(tenant,agent,native_key,pal)='used';
          assert public.portal_mary_used_mode_service(tenant,agent,cmd)='guided';
          raise sqlstate 'T8801';
        exception when sqlstate 'T8801' then null;
        end;
        assert public.portal_consume_runtime_channel_grant_service(binding,repeat('7',64),'tavus')->>'outcome'='acquired';
        assert (public.portal_commit_provider_effect_service('019f0000-0000-7000-8000-00000000fb23','tavus-guided','https://tavus.daily.co/guided',null)->>'committed')::boolean;
        assert public.portal_mary_turn_mode_service(tenant,agent,cmd,'019f0000-0000-7000-8000-00000000fb02') is null;
        assert public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-00000000fc90',binding,
          '019f0000-0000-7000-8000-00000000fb23','tavus','tavus-guided','https://tavus.daily.co/guided');
        assert public.portal_mary_turn_mode_service(tenant,agent,cmd,'019f0000-0000-7000-8000-00000000fb02')='guided';
        reset role;
        raise sqlstate 'T8701';
      exception when sqlstate 'T8701' then null;
      end;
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

-- 0085. The service provides invoice data. Interactive actors approve a digest only.
do $$
declare
  tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
  agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
  res constant uuid:='019f0000-0000-7000-8000-00000000fc01';
  receipt constant uuid:='019f0000-0000-7000-8000-00000000fc02';
  ev constant text:='provider_invoice_no_charge';
  ref constant text:='synthetic:openrouter:no-charge:85';
  fp text; who text; result jsonb;
begin
  assert app.data_governance_catalog_complete();
  foreach who in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(who,'app.mary_usage_reviews','select,insert,update,delete,truncate');
    assert not has_table_privilege(who,'app.mary_usage_approvals','select,insert,update,delete,truncate');
    assert has_function_privilege(who,'public.mary_approve_usage_review(text)','execute')=(who='authenticated');
    assert has_function_privilege(who,'app.stage_mary_usage_review(app.uuid_v7,app.uuid_v7,text,text,text,integer,integer,numeric)','execute')=(who='service_role');
  end loop;
  update app.mary_pilot_permits set issued_at=now()+interval '1 minute' where tenant_id=tenant and agent_id=agent;
  insert into public.ai_usage_reservations(id,cost_event_id,tenant_id,agent_id,idempotency_key,operation,state,
    max_input_tokens,max_output_tokens,max_cost_usd,provider_request_ref,failure_code,provider_dispatched_at)
  values(res,'019f0000-0000-7000-8000-00000000fc03',tenant,agent,'qa-mary-embedding-85','knowledge_query_embedding',
    'unknown',1000,0,0.001,'ppr_testreview85','provider_rejected',now()-interval '1 minute');
  assert not (select app.mary_usage_in_pilot(a) from public.ai_usage_reservations a where a.id=res);
  begin
    perform app.stage_mary_usage_review(res,receipt,repeat('a',64),ev,ref,null,null,null);
    raise exception 'unrelated earlier request';
  exception when insufficient_privilege then null; end;
  update public.ai_usage_reservations set provider_dispatched_at=now() where id=res;
  set local role service_role;
  begin
    perform public.portal_reconcile_ai_usage_service(receipt,res,ev,ref);
    raise exception 'unreviewed settlement';
  exception when insufficient_privilege then null; end;
  begin
    perform app.stage_mary_usage_review(res,receipt,repeat('a',64),ev,'T-123456789',null,null,null);
    raise exception 'ticket used as evidence';
  exception when invalid_parameter_value then null; end;
  begin
    perform app.stage_mary_usage_review(res,receipt,repeat('a',64),'provider_invoice_usage_confirmed',ref,1001,0,0.001);
    raise exception 'overage';
  exception when invalid_parameter_value then null; end;
  fp:=app.stage_mary_usage_review(res,receipt,repeat('a',64),ev,ref,null,null,null);
  assert fp=app.stage_mary_usage_review(res,receipt,repeat('a',64),ev,ref,null,null,null);
  begin
    perform app.stage_mary_usage_review(res,receipt,repeat('b',64),ev,ref,null,null,null);
    raise exception 'document changed';
  exception when unique_violation then null; end;
  reset role;
  set local role authenticated;
  foreach who in array array['10000000-0000-4000-8000-00000000fa02','10000000-0000-4000-8000-00000000fa03'] loop
    perform set_config('request.jwt.claim.sub',who,true);
    assert not public.mary_approve_usage_review(fp);
  end loop;
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa01';
  assert not public.mary_approve_usage_review(repeat('a',64));
  assert public.mary_approve_usage_review(fp);
  assert public.mary_approve_usage_review(fp);
  reset role;
  assert (select count(*)=1 from app.mary_usage_approvals where fingerprint=fp);
  begin
    perform public.portal_reconcile_ai_usage_service(receipt,res,ev,ref);
    raise exception 'self approval';
  exception when insufficient_privilege then null; end;
  update public.user_tenant_memberships set role='tenant_admin' where user_id='10000000-0000-4000-8000-00000000fa02';
  set local role authenticated;
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa02';
  assert public.mary_approve_usage_review(fp);
  reset role;
  begin
    update public.user_tenant_memberships set role='tenant_operator' where user_id='10000000-0000-4000-8000-00000000fa01';
    perform public.portal_reconcile_ai_usage_service(receipt,res,ev,ref);
    raise exception 'revoked admin';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_reconcile_ai_usage_service(receipt,res,ev,ref||'2');
    raise exception 'changed reference';
  exception when insufficient_privilege then null; end;
  begin
    perform public.portal_reconcile_ai_usage_service(receipt,res,'provider_invoice_usage_confirmed',ref,100,0,0.00001);
    raise exception 'changed billing outcome';
  exception when insufficient_privilege then null; end;
  assert (select state='unknown' from public.ai_usage_reservations where id=res);
  assert not exists(select 1 from public.ai_usage_reconciliation_receipts where reservation_id=res);
  set local role service_role;
  result:=public.portal_reconcile_ai_usage_service(receipt,res,ev,ref);
  assert result->>'state'='released' and result->>'replayed'='false';
  assert public.portal_reconcile_ai_usage_service(receipt,res,ev,ref)->>'replayed'='true';
  reset role;
  assert not exists(select 1 from public.cost_events where tenant_id=tenant and id='019f0000-0000-7000-8000-00000000fc03');
  assert not public.mary_approve_usage_review(fp);
  begin
    delete from app.mary_usage_approvals where fingerprint=fp;
    raise exception 'mutable approval';
  exception when sqlstate '55000' then null; end;
end $$;

do $$
declare
  res constant uuid:='019f0000-0000-7000-8000-00000000fc11';
  receipt constant uuid:='019f0000-0000-7000-8000-00000000fc12';
  cost_id constant uuid:='019f0000-0000-7000-8000-00000000fc13';
  ev constant text:='provider_invoice_usage_confirmed';
  ref constant text:='synthetic:openrouter:charge:85';
  fp text;
begin
  insert into public.ai_usage_reservations(id,cost_event_id,tenant_id,agent_id,idempotency_key,operation,state,
      max_input_tokens,max_output_tokens,max_cost_usd,provider_request_ref,failure_code,provider_dispatched_at)
    select res,cost_id,tenant_id,agent_id,'qa-mary-embedding-85-charge',operation,'unknown',
      max_input_tokens,max_output_tokens,max_cost_usd,'ppr_charge85',failure_code,provider_dispatched_at
    from public.ai_usage_reservations where id='019f0000-0000-7000-8000-00000000fc01';
  set local role service_role;
  begin
    perform app.stage_mary_usage_review(res,receipt,repeat('b',64),ev,ref,25,0,0.001000001);
    raise exception 'over-cap charge rounded down';
  exception when invalid_parameter_value then null; end;
  fp:=app.stage_mary_usage_review(res,receipt,repeat('b',64),ev,ref,25,0,0.00001);
  reset role;
  set local role authenticated;
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa01';
  assert public.mary_approve_usage_review(fp);
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa02';
  assert public.mary_approve_usage_review(fp);
  reset role;
  set local role service_role;
  begin
    perform public.portal_reconcile_ai_usage_service(receipt,res,ev,ref,25,0,0.00002);
    raise exception 'modified price';
  exception when insufficient_privilege then null; end;
  assert public.portal_reconcile_ai_usage_service(receipt,res,ev,ref,25,0,0.00001)->>'state'='committed';
  assert public.portal_reconcile_ai_usage_service(receipt,res,ev,ref,25,0,0.00001)->>'replayed'='true';
  reset role;
  assert (select count(*)=1 and sum(amount_usd)=0.00001 and sum(quantity)=25
    from public.cost_events where id=cost_id and tenant_id='019f0000-0000-7000-8000-00000000fa11');
  assert (select count(*)=1 from public.ai_usage_reconciliation_receipts where reservation_id=res);
end $$;
rollback;
