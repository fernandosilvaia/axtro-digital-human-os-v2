-- ADR 067. The public Axtro pilot has one global, non-renewing allocation.
-- request_id is a browser replay key, not a tenant or domain identity.
begin;

create table app.lia_hero_reservations (
  slot smallint primary key check (slot between 1 and 20),
  request_id uuid not null unique check (request_id::text ~ '^.{14}4...-[89ab]'),
  consent_version text not null check (consent_version = 'lia-br-v1'),
  ai_disclosure boolean not null check (ai_disclosure),
  voice_to_anam boolean not null check (voice_to_anam),
  reserved_at timestamptz not null
);
alter table app.lia_hero_reservations enable row level security;
revoke all on table app.lia_hero_reservations from public, anon, authenticated, service_role;

-- Only the portal service may attest to both purposes after validating
-- the exact consent document. No runtime role may change or refund a slot.
create function public.portal_reserve_lia_hero_service(p_request_id uuid, p_version text)
returns boolean language plpgsql volatile security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  accepted_at timestamptz := clock_timestamp();
begin
  if p_request_id is null or p_request_id::text !~ '^.{14}4...-[89ab]'
     or p_version is distinct from 'lia-br-v1' then
    return false;
  end if;

  -- Concurrent snapshots propose the same next slot. The unique index
  -- serializes those inserts even for different request IDs across replicas.
  insert into app.lia_hero_reservations
    (slot, request_id, consent_version, ai_disclosure, voice_to_anam, reserved_at)
  select coalesce(max(slot), 0) + 1, p_request_id, p_version, true, true, accepted_at
    from app.lia_hero_reservations
    having count(*) < 20
       and (max(reserved_at) is null or max(reserved_at) <= accepted_at - interval '260 seconds')
  on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.portal_reserve_lia_hero_service(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.portal_reserve_lia_hero_service(uuid, text) to service_role;

commit;
