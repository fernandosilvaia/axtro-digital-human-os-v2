-- ADR 067, revisão de 19/12/2026 (D-V2-253). A alocação pública da Lia deixa
-- de ser vitalícia e passa a renovar sozinha: no máximo 20 conversas em
-- qualquer janela de 31 dias. A janela cobre o ciclo de cobrança mais longo
-- da conta de vídeo, então o teto de 40 minutos de mídia por ciclo continua
-- valendo, seja qual for o dia em que o ciclo vira. O intervalo de 260
-- segundos entre conversas e a tentativa única por request_id não mudam.
-- Nenhum recibo é alterado nem apagado: slot segue como número de ordem, e a
-- chave primária nele continua serializando reservas concorrentes.
begin;

alter table app.lia_hero_reservations
  drop constraint lia_hero_reservations_slot_check,
  add constraint lia_hero_reservations_slot_check check (slot >= 1);

create or replace function public.portal_reserve_lia_hero_service(p_request_id uuid, p_version text)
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

  -- Concurrent snapshots propose the same next slot. The primary key
  -- serializes those inserts even for different request IDs across replicas.
  insert into app.lia_hero_reservations
    (slot, request_id, consent_version, ai_disclosure, voice_to_anam, reserved_at)
  select coalesce(max(slot), 0) + 1, p_request_id, p_version, true, true, accepted_at
    from app.lia_hero_reservations
    having count(*) filter (where reserved_at > accepted_at - interval '31 days') < 20
       and (max(reserved_at) is null or max(reserved_at) <= accepted_at - interval '260 seconds')
  on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.portal_reserve_lia_hero_service(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.portal_reserve_lia_hero_service(uuid, text) to service_role;

commit;
