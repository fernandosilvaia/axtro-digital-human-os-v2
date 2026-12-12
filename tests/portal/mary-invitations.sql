-- Run after 0082 on an isolated local cluster. All fixtures roll back.
begin;
set local plpgsql.check_asserts=on;
set local app.tenant_id='019f0000-0000-7000-8000-00000000fa12';

do $$
declare role_name text;
begin
  assert app.data_governance_catalog_complete(), 'lost governance capabilities';
  assert (select relrowsecurity and relforcerowsecurity from pg_class where oid='app.mary_video_invitations'::regclass);
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(role_name,'public.mary_my_reviews()','execute')=(role_name='authenticated');
    assert has_function_privilege(role_name,'public.mary_request_review_service(text,app.uuid_v7,app.uuid_v7,app.uuid_v7)','execute')=(role_name='service_role');
    assert not has_table_privilege(role_name,'app.mary_video_invitations','select,insert,update,delete,truncate');
    assert has_function_privilege(role_name,'public.mary_issue_invitation(app.uuid_v7,app.uuid_v7,text,timestamptz)','execute')=(role_name='authenticated');
    assert has_function_privilege(role_name,'public.mary_revoke_invitation(app.uuid_v7)','execute')=(role_name='authenticated');
    assert has_function_privilege(role_name,'public.mary_claim_invitation_service(text,text,text,app.uuid_v7,app.uuid_v7,text)','execute')=(role_name='service_role');
    assert has_function_privilege(role_name,'public.mary_stop_invitation_service(text)','execute')=(role_name='service_role');
    assert has_function_privilege(role_name,'public.mary_stopped_invitation_service(text,app.uuid_v7)','execute')=(role_name='service_role');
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
insert into public.tenant_subscriptions(id,tenant_id,stripe_customer_id,stripe_subscription_id,plan_id,status,current_period_start,current_period_end)
  values ('019f0000-0000-7000-8000-00000000fa41','019f0000-0000-7000-8000-00000000fa11','cus_MaryExample','sub_MaryExample','piloto','active',now(),now()+interval '30 days');

set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa01';
do $$
declare agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
        id constant uuid:='019f0000-0000-7000-8000-00000000fa51';
begin
  assert not public.mary_issue_invitation(id,agent,'bad',now());
  assert not public.mary_issue_invitation(id,agent,repeat('a',64),now()-interval '5 minutes');
  assert not public.mary_issue_invitation(id,agent,repeat('a',64),now()+interval '31 days');
  assert public.mary_issue_invitation(id,agent,repeat('a',64),now());
  assert not public.mary_issue_invitation(id,agent,repeat('a',64),now());
  assert public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa52',agent,repeat('b',64),now()+interval '11 minutes');
  assert public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa53',agent,repeat('c',64),now());
  assert public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa55',agent,repeat('5',64),now());
  assert public.mary_revoke_invitation('019f0000-0000-7000-8000-00000000fa53');
  assert not public.mary_revoke_invitation('019f0000-0000-7000-8000-00000000fa53');
end $$;

do $$
declare who text;
begin
  foreach who in array array['10000000-0000-4000-8000-00000000fa02','10000000-0000-4000-8000-00000000fa03'] loop
    perform set_config('request.jwt.claim.sub',who,true);
    assert not public.mary_revoke_invitation('019f0000-0000-7000-8000-00000000fa51');
    assert not public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa54','019f0000-0000-7000-8000-00000000fa31',repeat('d',64),now());
  end loop;
end $$;
reset role;
set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa01';

savepoint synthetic_hold;
do $$
declare tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
begin
  insert into app.data_legal_hold_authority_keys(key_id,authority_code,key_material,key_fingerprint,active,revoked_at)
    values ('019f0000-0000-7000-8000-00000000fd80','court_order',convert_to(repeat('x',32),'UTF8'),
      app.sha256_text(repeat('x',32)),false,now());
  insert into public.data_legal_holds(tenant_id,id,purpose_code,authority_code,authorization_id,authorization_fingerprint,
    authority_key_id,authority_key_fingerprint,issuer_actor_fingerprint,state,expires_at)
    values (tenant,'019f0000-0000-7000-8000-00000000fd81','litigation','court_order',
      '019f0000-0000-7000-8000-00000000fd82',repeat('7',64),'019f0000-0000-7000-8000-00000000fd80',
      app.sha256_text(repeat('x',32)),repeat('9',64),'active',now()+interval '1 day');
  begin
    delete from public.user_tenant_memberships where tenant_id=tenant and actor_id='019f0000-0000-7000-8000-00000000fa21';
    raise exception 'expected legal hold to prevent cascade';
  exception when sqlstate '55000' then assert sqlerrm='invitation disposition blocked';
  end;
end $$;
rollback to synthetic_hold;

do $$
declare
  tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
  agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
  invitation constant uuid:='019f0000-0000-7000-8000-00000000fa51';
  stop_hash constant text:=repeat('d',64);
  disclosure constant text:=repeat('e',64);
  receipt jsonb;
begin
  update app.mary_video_invitations set starts_at=now()-interval '30 minutes',issued_at=now()-interval '1 hour'
    where tenant_id=tenant and id='019f0000-0000-7000-8000-00000000fa55';
  assert public.mary_claim_invitation_service(repeat('5',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  update public.user_tenant_memberships set role='tenant_operator'
    where tenant_id=tenant and actor_id='019f0000-0000-7000-8000-00000000fa21';
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  update public.user_tenant_memberships set role='tenant_admin'
    where tenant_id=tenant and actor_id='019f0000-0000-7000-8000-00000000fa21';
  update public.agent_brain_config set enabled=false where tenant_id=tenant and agent_id=agent;
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  update public.agent_brain_config set enabled=true where tenant_id=tenant and agent_id=agent;
  update public.agent_video_config set closer_vertical='metodo_silva' where tenant_id=tenant and agent_id=agent;
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  update public.agent_video_config set closer_vertical='life_insurance_qualification' where tenant_id=tenant and agent_id=agent;
  set local role service_role;
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,'019f0000-0000-7000-8000-00000000fa12',agent,'maryqa001') is null;
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,tenant,agent,'maryqa002') is null;
  assert public.mary_claim_invitation_service(repeat('a',64),stop_hash,null,tenant,agent,'maryqa001') is null;
  assert public.mary_claim_invitation_service(repeat('b',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  assert public.mary_claim_invitation_service(repeat('c',64),stop_hash,disclosure,tenant,agent,'maryqa001') is null;
  receipt:=public.mary_claim_invitation_service(repeat('a',64),stop_hash,disclosure,tenant,agent,'maryqa001');
  assert receipt->>'accepted_at' is not null and receipt-'accepted_at'=jsonb_build_object(
    'schema_version','2.0.0','invitation_id',invitation,'tenant_id',tenant,'agent_id',agent,
    'sponsor_actor_id','019f0000-0000-7000-8000-00000000fa21','disclosure_version','mary-life-pt-v1','disclosure_hash',disclosure);
  assert public.mary_claim_invitation_service(repeat('a',64),repeat('f',64),disclosure,tenant,agent,'maryqa001') is null;
  assert public.mary_stop_invitation_service(stop_hash) is null, 'cannot stop until provider binding';
  set local role authenticated;
  assert not public.mary_revoke_invitation(invitation);
end $$;
reset role;

-- Exercise the real runtime and paid-effect receipts with an inert provider reference.
do $$
declare
  tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
  agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
  invitation constant uuid:='019f0000-0000-7000-8000-00000000fa51';
  binding constant uuid:='019f0000-0000-7000-8000-00000000fb01';
  reservation constant uuid:='019f0000-0000-7000-8000-00000000fb06';
  effect constant text:='effect:'||left(app.sha256_text(invitation::text||chr(31)||'tavus:mary-life'),40);
  stop_hash constant text:=repeat('d',64);
  purposes constant text[]:=array['recording','persistent_transcription','behavioral_analysis','visual_analysis'];
  receipt jsonb;
begin
  set local role service_role;
  receipt:=public.portal_admit_runtime_channel_service(binding,tenant,'019f0000-0000-7000-8000-00000000fa21',agent,
    '019f0000-0000-7000-8000-00000000fb02','019f0000-0000-7000-8000-00000000fb03','tavus_video',
    purposes,repeat('7',64),0,'019f0000-0000-7000-8000-00000000fb04',
    'mary-life-pt-v1',repeat('e',64),'visual','pt-BR',
    jsonb_build_object('id','019f0000-0000-7000-8000-00000000fb05','subjectRef','life-guest:'||invitation::text,
      'jurisdiction','global','evidenceHash',repeat('6',64),'method','click'),
    (select jsonb_agg(jsonb_build_object('id','019f0000-0000-7000-8000-00000000fb1'||n::text,
        'subjectRef','life-guest:'||invitation::text,'capability',purpose,
        'jurisdiction','global','evidenceHash',repeat(n::text,64),'method','click'))
      from unnest(purposes) with ordinality as entries(purpose,n)));
  assert receipt->>'outcome'='issued';
  assert public.portal_consume_runtime_channel_grant_service(binding,repeat('7',64),'tavus')->>'outcome'='acquired';
  receipt:=public.portal_begin_provider_effect_service(reservation,'019f0000-0000-7000-8000-00000000fb07',tenant,agent,
    effect,'tavus','tavus_conversation','tavus_video_daily',invitation::text,'axtro_conversation_overage',600);
  assert receipt->>'outcome'='reserved';
  assert (public.portal_mark_provider_effect_in_flight_service(reservation)->>'acquired')::boolean;
  assert (public.portal_commit_provider_effect_service(reservation,'maryqa01','https://tavus.daily.co/maryqa01')->>'committed')::boolean;
  assert public.mary_request_review_service(stop_hash,tenant,agent,binding) is null;
  assert public.mary_stop_invitation_service(stop_hash) is null, 'missing binding receipt';
  assert public.portal_bind_runtime_provider_channel_service('019f0000-0000-7000-8000-00000000fb08',binding,reservation,
    'tavus','maryqa01','https://tavus.daily.co/maryqa01');
  assert public.mary_stop_invitation_service(repeat('a',64)) is null, 'join cannot stop';
  assert not public.mary_stopped_invitation_service(stop_hash,reservation), 'unleased confirmation';
  assert public.mary_request_review_service(repeat('a',64),tenant,agent,binding) is null;
  assert public.mary_request_review_service(stop_hash,'019f0000-0000-7000-8000-00000000fa12',agent,binding) is null;
  receipt:=public.mary_request_review_service(stop_hash,tenant,agent,binding);
  assert receipt->>'status'='succeeded' and receipt->>'intent_id'=invitation::text;
  assert public.mary_request_review_service(stop_hash,tenant,agent,reservation)=receipt;
  set local role authenticated;
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa03';
  assert not exists(select from public.mary_my_reviews());
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa02';
  assert not exists(select from public.mary_my_reviews());
  set local request.jwt.claim.sub='10000000-0000-4000-8000-00000000fa01';
  assert (select count(*) from public.mary_my_reviews() where invitation_id=invitation)=1;
  set local role service_role;
  receipt:=public.mary_stop_invitation_service(stop_hash);
  assert public.mary_request_review_service(stop_hash,tenant,agent,reservation) is null;
  assert receipt=jsonb_build_object('tenant_id',tenant,'agent_id',agent,'invitation_id',invitation,'provider_ref','maryqa01','reservation_id',reservation);
  assert public.mary_stop_invitation_service(stop_hash) is null, 'lease excludes concurrent stop';
  assert not public.mary_stopped_invitation_service(stop_hash,invitation), 'wrong reservation';
  reset role;
  update app.mary_video_invitations set stop_claimed_at=clock_timestamp()-interval '61 seconds'
    where tenant_id=tenant and id=invitation;
  set local role service_role;
  assert public.mary_stop_invitation_service(stop_hash)=receipt, 'retry the same room after lease loss';
  assert public.mary_stopped_invitation_service(stop_hash,reservation);
  assert public.mary_stopped_invitation_service(stop_hash,reservation), 'idempotent confirmation';
  reset role;
  update app.mary_video_invitations set stop_claimed_at=clock_timestamp()-interval '61 seconds'
    where tenant_id=tenant and id=invitation;
  set local role service_role;
  assert public.mary_stop_invitation_service(stop_hash) is null, 'no dispatch after confirmed stop';
end $$;
reset role;

do $$
declare tenant constant uuid:='019f0000-0000-7000-8000-00000000fa11';
        agent constant uuid:='019f0000-0000-7000-8000-00000000fa31';
begin
  update app.mary_video_invitations set issued_at=now()-interval '2 days',starts_at=now()-interval '2 days'
    where tenant_id=tenant and id='019f0000-0000-7000-8000-00000000fa55';
  for i in 4..60 loop
    assert public.mary_issue_invitation(('019f0000-0000-7000-8000-00000000fd'||lpad(i::text,2,'0'))::uuid,
      agent,app.sha256_text('synthetic:'||i::text),now());
  end loop;
  assert not public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa54',agent,repeat('f',64),now());
  assert (select count(*) from app.mary_video_invitations where tenant_id=tenant)=60;
  update public.tenants set data_governance_state='fenced',status='closing' where id=tenant;
  assert not exists(select 1 from app.mary_video_invitations where tenant_id=tenant);
  assert not public.mary_issue_invitation('019f0000-0000-7000-8000-00000000fa54','019f0000-0000-7000-8000-00000000fa31',repeat('f',64),now());
  assert app.current_tenant_id()='019f0000-0000-7000-8000-00000000fa12', 'RPC changed caller tenant context';
end $$;
rollback;
