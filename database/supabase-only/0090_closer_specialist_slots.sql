-- Public Axtro desk only. No tenant calendar, contact details or meeting content.
begin;
create table app.closer_specialist_slots (
  day date not null,
  slot text not null,
  receipt uuid not null unique,
  held_at timestamptz not null,
  confirmed_at timestamptz,
  primary key (day, slot)
);
alter table app.closer_specialist_slots enable row level security;
revoke all on table app.closer_specialist_slots from public, anon, authenticated, service_role;

create function public.portal_closer_schedule_service(p_day date)
returns text[] language sql stable security definer set search_path = ''
as $$
  select array(
    select to_char(t, 'HH24:MI')
    from generate_series(timestamp '2000-01-01 09:00', timestamp '2000-01-01 17:30', interval '30 minutes') t
    where p_day - (statement_timestamp() at time zone 'America/Sao_Paulo')::date between 1 and 60
      and extract(isodow from p_day) between 1 and 5
      and to_char(p_day,'MM-DD') not in ('01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25')
      and extract(hour from t) <> 12
      and not exists (
        select 1 from app.closer_specialist_slots s where s.day = p_day and s.slot = to_char(t, 'HH24:MI')
          and (s.confirmed_at is not null or s.held_at > statement_timestamp() - interval '3 minutes')
      )
    order by t
  );
$$;

create function public.portal_closer_hold_service(p_day date, p_slot text, p_receipt uuid)
returns boolean language plpgsql volatile security definer set search_path = '' set lock_timeout = '2s'
as $$
begin
  if p_receipt is null or p_slot is null or not (p_slot = any(public.portal_closer_schedule_service(p_day))) then
    return false;
  end if;
  insert into app.closer_specialist_slots as old (day, slot, receipt, held_at)
  values (p_day, p_slot, p_receipt, clock_timestamp())
  on conflict (day,slot) do update set held_at = excluded.held_at, receipt = excluded.receipt
    where old.confirmed_at is null and old.held_at <= clock_timestamp() - interval '3 minutes';
  return found;
end;
$$;

create function public.portal_closer_confirm_service(p_receipt uuid)
returns boolean language plpgsql volatile security definer set search_path = '' set lock_timeout = '2s'
as $$
begin
  update app.closer_specialist_slots set confirmed_at = clock_timestamp()
    where receipt = p_receipt and confirmed_at is null and held_at > clock_timestamp() - interval '3 minutes';
  return found or exists (select 1 from app.closer_specialist_slots where receipt = p_receipt and confirmed_at is not null);
end;
$$;

revoke all on function public.portal_closer_schedule_service(date), public.portal_closer_hold_service(date,text,uuid),
  public.portal_closer_confirm_service(uuid) from public, anon, authenticated, service_role;
grant execute on function public.portal_closer_schedule_service(date), public.portal_closer_hold_service(date,text,uuid),
  public.portal_closer_confirm_service(uuid) to service_role;
commit;
