"use client";

import { useEffect, useState } from "react";
import { validSlots, workingDay } from "./contract";
import { fill, HTML_LANG, type Locale } from "../../lib/i18n/region";
import { agenda as en } from "../i18n/en";
import { agenda as es } from "../i18n/es";
import styles from "./form.module.css";

const pt = {
  group: "Escolha a data da ligação",
  previous: "Mês anterior",
  next: "Próximo mês",
  week: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
  pick: "Escolha um dia útil. Horários de Brasília.",
  loading: "Consultando horários…",
  failed: "Não foi possível consultar a agenda.",
  free: "Horários livres em {date} · Brasília",
  full: "Dia completo. Escolha outra data.",
  retry: "Consultar novamente",
  times: "Horários livres",
};
export type AgendaCopy = typeof pt;
const copy: Record<Locale, AgendaCopy> = { pt, en, es };

type Props = {
  min: string;
  max: string;
  day: string;
  slot: string;
  choose: (day: string, slot: string) => void;
  locale?: Locale;
};

function monthStart(day: string, offset = 0) {
  const date = new Date(day);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
}
const iso = (date: Date) => date.toISOString().slice(0, 10);

export function Agenda({ min, max, day, slot, choose, locale = "pt" }: Props) {
  const t = copy[locale];
  const local = (date: Date, options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString(HTML_LANG[locale], { ...options, timeZone: "UTC" });
  const [first, setFirst] = useState(() => monthStart(min));
  const [result, setResult] = useState<{ date: string, slots: string[] | null }>();
  const next = monthStart(iso(first), 1);
  const total = new Date(+next - 86400000).getUTCDate();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!day) return;
    const cancel = new AbortController();
    const timer = setTimeout(() => cancel.abort(), 9000);
    let stale = false;
    async function load() {
      try {
        const response = await fetch("/api/agenda?date=" + day, {
          cache: "no-store", credentials: "omit", signal: cancel.signal,
        });
        const slots: unknown = response.ok ? await response.json() : null;
        if (!stale) setResult({ date: day, slots: validSlots(slots) ? slots : null });
      } catch {
        if (!stale) setResult({ date: day, slots: null });
      } finally { clearTimeout(timer); }
    }
    void load();
    return () => { stale = true; clearTimeout(timer); cancel.abort(); };
  }, [day, reload]);

  function switchMonth(offset: number) {
    choose("", "");
    setResult(undefined);
    setFirst(monthStart(iso(first), offset));
  }
  const slots = day && result?.date === day ? result.slots : undefined;
  return (
    <div className={styles.agenda} role="group" aria-label={t.group}>
      <div className={styles.month}>
        <button type="button" aria-label={t.previous} disabled={iso(first) <= min} onClick={() => switchMonth(-1)}>‹</button>
        <strong aria-live="polite">{local(first, { month: "long", year: "numeric" })}</strong>
        <button type="button" aria-label={t.next} disabled={iso(next) > max} onClick={() => switchMonth(1)}>›</button>
      </div>
      <div className={styles.days}>
        {t.week.map(label => <span key={label}>{label}</span>)}
        {Array.from({ length: total }, (_, index) => {
          const date = new Date(+first + index * 86400000);
          const key = iso(date);
          return <button type="button" key={key} style={index === 0 ? { gridColumnStart: first.getUTCDay() + 1 } : undefined}
            aria-label={local(date, {dateStyle:"full"})} disabled={key < min || key > max || !workingDay(key)}
            aria-pressed={day === key} onClick={() => { if (day !== key) { setResult(undefined); choose(key, ""); } }}>
            {index + 1}
          </button>;
        })}
      </div>
      <p role="status">{!day ? t.pick :
        slots === undefined ? t.loading : slots === null ? t.failed :
        slots.length ? fill(t.free, { date: locale === "pt" ? day.split("-").reverse().join("/")
          : local(new Date(day), { day: "2-digit", month: "2-digit", year: "numeric" }) }) : t.full}</p>
      {slots === null && <button type="button" onClick={() => { setResult(undefined); setReload(n => n + 1); }}>{t.retry}</button>}
      {!!slots?.length && <div className={styles.times} role="group" aria-label={t.times}>
        {slots.map(time => <button key={time} type="button" aria-pressed={time === slot}
          onClick={() => choose(day, time)}>{time}</button>)}
      </div>}
      <input type="hidden" name="date" value={day} />
      <input type="hidden" name="period" value={slot} />
    </div>
  );
}
