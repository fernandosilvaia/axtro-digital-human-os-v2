-- ADR-055. No data changes, settlement, or browser access to finance.
begin;
create table app.mary_usage_reviews (
  tenant_id app.uuid_v7 not null,
  reservation_id app.uuid_v7 not null,
  receipt_id app.uuid_v7 not null unique,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  document_hash text not null check (document_hash ~ '^[a-f0-9]{64}$'),
  requested_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id,reservation_id),
  unique (tenant_id,fingerprint),
  foreign key (tenant_id,reservation_id) references public.ai_usage_reservations(tenant_id,id)
);
create table app.mary_usage_approvals (
  tenant_id app.uuid_v7 not null,
  fingerprint text not null,
  actor_id app.uuid_v7 not null,
  principal_hash text not null,
  approved_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id,fingerprint,actor_id),
  unique (tenant_id,fingerprint,principal_hash),
  foreign key (tenant_id,fingerprint) references app.mary_usage_reviews(tenant_id,fingerprint)
);
alter table app.mary_usage_reviews enable row level security;
alter table app.mary_usage_reviews force row level security;
alter table app.mary_usage_approvals enable row level security;
alter table app.mary_usage_approvals force row level security;
revoke all on app.mary_usage_reviews,app.mary_usage_approvals from public,anon,authenticated,service_role;
create trigger review_append_only before update or delete on app.mary_usage_reviews
  for each row execute function app.prevent_mutation();
create trigger approval_append_only before update or delete on app.mary_usage_approvals
  for each row execute function app.prevent_mutation();
create trigger data_governance_write_fence before insert on app.mary_usage_reviews
  for each row execute function app.enforce_data_governance_write_fence();
create trigger data_governance_write_fence before insert on app.mary_usage_approvals
  for each row execute function app.enforce_data_governance_write_fence();

-- Hash the exact 0073 receipt fields, including a digest of the verified document.
create function app.mary_usage_fingerprint(r public.ai_usage_reservations, receipt app.uuid_v7,
  doc text, evidence text, ref text, tokens_in integer, tokens_out integer, amount numeric)
returns text language sql immutable set search_path='' as $$
  select app.sha256_tuple('mary-usage-v1',r.tenant_id::text,r.agent_id::text,r.id::text,
    r.provider_request_ref,receipt::text,doc,evidence,ref,tokens_in::text,tokens_out::text,
    amount::numeric(20,8)::text)
$$;
revoke all on function app.mary_usage_fingerprint(public.ai_usage_reservations,app.uuid_v7,text,text,text,integer,integer,numeric)
  from public,anon,authenticated,service_role;

-- Match only the interval between the rejected room and its replacement permit.
create function app.mary_usage_in_pilot(r public.ai_usage_reservations)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from app.mary_pilot_permits p
      join public.provider_effect_reservations v on v.tenant_id=p.tenant_id
        and v.agent_id=p.agent_id and v.id=p.replaces_id
      join public.provider_effect_reconciliation_receipts x on x.tenant_id=v.tenant_id
        and x.reservation_id=v.id and x.evidence='reconciliation_absent'
    where p.tenant_id=r.tenant_id and p.agent_id=r.agent_id
      and v.state='released' and v.release_evidence=x.evidence
      and v.provider_id='tavus' and v.effect_kind='tavus_conversation'
      and v.failure_code='provider_rejected' and v.max_duration_seconds=120
      and r.provider_dispatched_at>=v.created_at and r.provider_dispatched_at<p.issued_at
  )
$$;
revoke all on function app.mary_usage_in_pilot(public.ai_usage_reservations)
  from public,anon,authenticated,service_role;

-- Private staging only after document review. A ticket number is not an invoice.
create function app.stage_mary_usage_review(reservation app.uuid_v7, receipt app.uuid_v7,
  doc text, evidence text, ref text, tokens_in integer, tokens_out integer, amount numeric)
returns text language plpgsql security definer set search_path='' as $$
declare r public.ai_usage_reservations%rowtype; fp text; prior text:=current_setting('app.tenant_id',true);
begin
  select a.* into r from public.ai_usage_reservations a
    join public.tenants t on t.id=a.tenant_id and t.status='active' and t.data_governance_state='open'
    where a.id=reservation and a.state='unknown' and a.failure_code='provider_rejected'
      and a.operation='knowledge_query_embedding' and app.mary_usage_in_pilot(a)
    for update of a;
  if not found then raise exception 'review unavailable' using errcode='42501'; end if;
  if (receipt is not null and doc ~ '^[a-f0-9]{64}$' and ref ~ '^[A-Za-z0-9][A-Za-z0-9:._/-]{7,254}$'
      and ref !~* '^(ppr_|T-[0-9]+$)' and (
        (evidence='provider_invoice_no_charge' and tokens_in is null and tokens_out is null and amount is null)
        or (evidence='provider_invoice_usage_confirmed' and tokens_in between 1 and r.max_input_tokens
            and tokens_out=0 and amount between 0 and r.max_cost_usd and amount=round(amount,8)
            and round(round(amount/nullif(tokens_in,0),10)*tokens_in,8)=amount)
      )) is not true then raise exception 'invalid invoice' using errcode='22023'; end if;
  fp:=app.mary_usage_fingerprint(r,receipt,doc,evidence,ref,tokens_in,tokens_out,amount);
  perform set_config('app.tenant_id',r.tenant_id::text,true);
  insert into app.mary_usage_reviews(tenant_id,reservation_id,receipt_id,fingerprint,document_hash)
    values(r.tenant_id,r.id,receipt,fp,doc) on conflict (tenant_id,reservation_id) do nothing;
  if not exists(select 1 from app.mary_usage_reviews v where v.tenant_id=r.tenant_id
      and v.reservation_id=r.id and v.fingerprint=fp) then
    raise exception 'review conflict' using errcode='23505';
  end if;
  perform set_config('app.tenant_id',coalesce(prior,''),true);
  return fp;
end $$;
revoke all on function app.stage_mary_usage_review(app.uuid_v7,app.uuid_v7,text,text,text,integer,integer,numeric)
  from public,anon,authenticated,service_role;
grant execute on function app.stage_mary_usage_review(app.uuid_v7,app.uuid_v7,text,text,text,integer,integer,numeric)
  to service_role;

-- An authenticated user can only attest to the exact document reviewed independently.
create function public.mary_approve_usage_review(p_fingerprint text)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.user_tenant_memberships%rowtype; prior text:=current_setting('app.tenant_id',true);
begin
  select * into m from public.user_tenant_memberships where user_id=auth.uid() and role='tenant_admin' for share;
  if not found or length(p_fingerprint) is distinct from 64 then return false; end if;
  perform 1 from app.mary_usage_reviews v
    join public.ai_usage_reservations r on r.tenant_id=v.tenant_id and r.id=v.reservation_id
    join public.tenants t on t.id=v.tenant_id and t.status='active' and t.data_governance_state='open'
    where v.tenant_id=m.tenant_id and v.fingerprint=p_fingerprint and r.state='unknown'
    for update of r;
  if not found then return false; end if;
  perform set_config('app.tenant_id',m.tenant_id::text,true);
  insert into app.mary_usage_approvals(tenant_id,fingerprint,actor_id,principal_hash)
    values(m.tenant_id,p_fingerprint,m.actor_id,app.sha256_tuple(m.tenant_id::text,m.user_id::text))
    on conflict do nothing;
  perform set_config('app.tenant_id',coalesce(prior,''),true);
  return exists(select 1 from app.mary_usage_approvals a where a.tenant_id=m.tenant_id
    and a.fingerprint=p_fingerprint and a.actor_id=m.actor_id
    and a.principal_hash=app.sha256_tuple(m.tenant_id::text,m.user_id::text));
end $$;
revoke all on function public.mary_approve_usage_review(text) from public,anon,authenticated,service_role;
grant execute on function public.mary_approve_usage_review(text) to authenticated;

-- Even the existing service-only writer must present a matching reviewed invoice.
create function app.require_mary_usage_reviews() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.ai_usage_reservations%rowtype; v app.mary_usage_reviews%rowtype; approvals integer;
begin
  select * into r from public.ai_usage_reservations where tenant_id=new.tenant_id and id=new.reservation_id;
  if r.operation<>'knowledge_query_embedding' or r.failure_code is distinct from 'provider_rejected' then return new; end if;
  select * into v from app.mary_usage_reviews where tenant_id=r.tenant_id and reservation_id=r.id;
  if not found and not app.mary_usage_in_pilot(r) then return new; end if;
  if r.state<>'unknown' or v.receipt_id is distinct from new.id or v.fingerprint is distinct from
    app.mary_usage_fingerprint(r,new.id,v.document_hash,new.evidence,new.provider_receipt_ref,
      new.actual_input_tokens,new.actual_output_tokens,new.reported_cost_usd)
    then raise exception 'unverified invoice' using errcode='42501'; end if;
  select count(*) into approvals from (
    select m.actor_id from app.mary_usage_approvals a
    join public.user_tenant_memberships m on m.tenant_id=a.tenant_id and m.actor_id=a.actor_id
    join public.tenants t on t.id=m.tenant_id
    where a.tenant_id=r.tenant_id and a.fingerprint=v.fingerprint and m.role='tenant_admin'
      and a.principal_hash=app.sha256_tuple(m.tenant_id::text,m.user_id::text)
      and t.status='active' and t.data_governance_state='open'
    order by m.actor_id limit 2 for share of m,t
  ) valid;
  if approvals<>2 then raise exception 'independent review required' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function app.require_mary_usage_reviews() from public,anon,authenticated,service_role;
create trigger require_mary_usage_reviews before insert on public.ai_usage_reconciliation_receipts
  for each row execute function app.require_mary_usage_reviews();
commit;
