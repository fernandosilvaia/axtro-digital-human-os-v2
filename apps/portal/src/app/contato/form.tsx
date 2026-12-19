"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import { requestContact } from "./action";
import { Agenda } from "./agenda";
import { calendarFile, contact, normalizePhone, preferredDates, slotStart, type ContactStatus } from "./contract";
import { fill, HTML_LANG, PRIVACY_PATH, type Locale, type Market } from "../../lib/i18n/region";
import { form as en } from "../i18n/en";
import { form as es } from "../i18n/es";
import styles from "./form.module.css";

const pt = {
  when: "{date} às {time} (Brasília)",
  local: "{time} no seu horário",
  booked: "Conversa agendada para {when}.",
  call: "Um especialista da Axtro vai ligar para o telefone informado. Reserve 30 minutos.",
  calendar: "Adicionar ao calendário",
  invite: { summary: "Conversa com especialista da Axtro", description: "A equipe do Closer vai ligar para o telefone informado." },
  change: ["Para remarcar ou cancelar, escreva para ", "."],
  uncertain: ["A equipe recebeu o pedido, mas não conseguimos verificar a reserva. Consulte ", " antes de tentar novamente."],
  sent: "Pedido enviado.",
  reply: "A equipe da Axtro poderá responder pelo e-mail que você informou.",
  label: "Contato com a Axtro",
  legend: "O que você procura?",
  specialist: "Com especialista",
  proposal: "Proposta",
  info: "Informações",
  selection: "Ligação de 30 min · {when}",
  taken: "Esse horário acabou de ser reservado. Escolha outro.",
  name: "Seu nome",
  email: "E-mail de contato",
  phone: { br: "Telefone com DDD", latam: "Telefone com código do país", us: "Telefone com código de área" },
  phoneHint: {
    br: "Informe o DDD e o número. Para outros países, comece com + e o código do país.",
    latam: "Comece com + e o código do país. Exemplo: +52 55 1234 5678.",
    us: "Informe o código de área e o número. Para outros países, comece com + e o código do país.",
  },
  company: "Empresa",
  consent: ["Autorizo a Axtro a responder a este pedido ", "por e-mail ou telefone", "por e-mail", ". "],
  privacy: "Privacidade",
  sending: "Enviando…",
  confirm: "Confirmar agendamento",
  askProposal: "Pedir proposta",
  askInfo: "Pedir informações",
  invalid: "Revise seus dados de contato e confira a autorização.",
  date: "Escolha um dia de segunda a sexta nos próximos 60 dias, a partir de amanhã, e um horário.",
  unavailable: ["Não foi possível confirmar o envio. Se precisar, escreva para ", "."],
};
export type FormCopy = typeof pt;
const copy: Record<Locale, FormCopy> = { pt, en, es };

const PHONE_EXAMPLE: Record<Market, string> = { br: "(11) 91234-5678", latam: "+52 55 1234 5678", us: "(305) 555-0123" };

export function ContactForm({ plan, locale = "pt", market = "br" }: { plan?: string | undefined, locale?: Locale, market?: Market }) {
  const t = copy[locale];
  const [dates, setDates] = useState<ReturnType<typeof preferredDates>>();
  const [test, setTest] = useState(!plan);
  const [consent, setConsent] = useState(false);
  const [values, setValues] = useState({ name: "", company: "", email: "", phone: "", date: "", period: "" });
  const [status, submit, pending] = useActionState(async (previous: ContactStatus, data: FormData) => {
    const result = await requestContact(previous, data);
    if (result === "taken" || result === "date" || result === "unavailable") {
      setValues(old => ({ ...old, date: "", period: "" }));
      setConsent(false);
    }
    return result;
  }, "idle");
  const finished = status === "accepted" || status === "booked" || status === "uncertain";
  const changeIntent = useCallback((next: boolean) => {
    if (pending || finished || next === test) return;
    setConsent(false);
    setValues(old => ({ ...old, date: "", period: "" }));
    setTest(next);
  }, [test, pending, finished]);
  useEffect(() => { setDates(preferredDates(new Date())); }, []);
  useEffect(() => {
    // Reabrir o mesmo plano deve respeitar a ação mais recente do visitante.
    function selectIntent(event: MouseEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href='#agendar']") : null;
      if (link) changeIntent(link.dataset.contact !== "proposal");
    }
    document.addEventListener("click", selectIntent);
    return () => document.removeEventListener("click", selectIntent);
  }, [changeIntent]);
  function input(name: keyof typeof values) {
    return {
      name,
      value: values[name],
      required: true,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const value = event.currentTarget.value;
        setValues(previous => ({ ...previous, [name]: value }));
      },
    };
  }
  // A agenda é publicada no horário de Brasília. Quem está em outro fuso vê também o próprio horário.
  let when = "";
  if (values.date && values.period) {
    const date = locale === "pt" ? values.date.split("-").reverse().join("/")
      : new Date(values.date + "T12:00:00Z").toLocaleDateString(HTML_LANG[locale], { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });
    when = fill(t.when, { date, time: values.period });
    const start = slotStart(values.date, values.period);
    const here = start.toLocaleTimeString(HTML_LANG[locale], { hour: "2-digit", minute: "2-digit" });
    const brasilia = start.toLocaleTimeString(HTML_LANG[locale], { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    if (here !== brasilia) when += " · " + fill(t.local, { time: here });
  }
  const invalidPhone = values.phone && !normalizePhone(values.phone, market);
  const manual = <a href={`mailto:${contact}?subject=Axtro%20Closer`}>{contact}</a>;
  if (status === "booked") {
    const calendar = "data:text/calendar;charset=utf-8," + encodeURIComponent(calendarFile(values.date, values.period, new Date(), t.invite));
    return <div className={styles.card} role="status">
      <strong>{fill(t.booked, { when })}</strong>
      <span>{t.call}</span>
      <a download="axtro-closer.ics" href={calendar}>{t.calendar}</a>
      <span>{t.change[0]}{manual}{t.change[1]}</span>
    </div>;
  }
  if (status === "uncertain") return <div className={styles.card} role="status">
    {t.uncertain[0]}{manual}{t.uncertain[1]}
  </div>;
  if (status === "accepted") return <div className={styles.card} role="status">
    <strong>{t.sent}</strong><span>{t.reply}</span>
  </div>;
  return (
    <form className={styles.card} action={submit} aria-label={t.label}>
      <fieldset disabled={!dates || pending}>
        <legend>{t.legend}</legend>
        <div className={styles.pair}>
          <label className={styles.choice}>
            <input type="radio" name="intent" value="test" checked={test} onChange={() => changeIntent(true)} />{t.specialist}
          </label>
          <label className={styles.choice}>
            <input type="radio" name="intent" value="info" checked={!test} onChange={() => changeIntent(false)} />{plan ? t.proposal : t.info}
          </label>
        </div>
        {plan && <input type="hidden" name="plan" value={plan} />}
        <input type="hidden" name="market" value={market} />
        <input type="hidden" name="locale" value={locale} />
        <input name="website" className={styles.trap} aria-hidden="true" tabIndex={-1} autoComplete="off" />
        {test && dates && <Agenda {...dates} day={values.date} slot={values.period} locale={locale}
          choose={(date, period) => {
            setValues(old => ({ ...old, date, period }));
            setConsent(false);
          }} />}
        {test && values.period && <strong className={styles.selection}>{fill(t.selection, { when })}</strong>}
        {test && status === "taken" && !values.date && <span role="alert">{t.taken}</span>}
        <label>{t.name}<input {...input("name")} autoComplete="name" minLength={2} maxLength={80} /></label>
        <div className={styles.pair}>
          <label>{t.email}<input {...input("email")} type="email" autoComplete="email" maxLength={254} /></label>
          {test ? <label>{t.phone[market]}<input {...input("phone")} type="tel" autoComplete="tel"
              maxLength={25} placeholder={PHONE_EXAMPLE[market]} aria-invalid={!!invalidPhone} /></label>
            : <label>{t.company}<input {...input("company")} autoComplete="organization" maxLength={100} /></label>}
        </div>
        {test && invalidPhone && <span className={styles.hint}>{t.phoneHint[market]}</span>}
        <label className={styles.permission}>
          <input type="checkbox" name="consent" value="contact" checked={consent} onChange={event => setConsent(event.target.checked)} required />
          <span>{t.consent[0]}{test ? t.consent[1] : t.consent[2]}{t.consent[3]}<a href={PRIVACY_PATH[locale]} target="_blank" rel="noopener">{t.privacy}</a></span>
        </label>
        <button type="submit" disabled={Boolean(test && (!values.period || invalidPhone))}>{pending ? t.sending : test ? t.confirm : plan ? t.askProposal : t.askInfo}</button>
      </fieldset>
      <div role="status" aria-live="polite" className={styles.feedback}>
        {!pending && status === "invalid" && t.invalid}
        {!pending && test && status === "date" && t.date}
        {!pending && status === "unavailable" && <>{t.unavailable[0]}{manual}{t.unavailable[1]}</>}
      </div>
    </form>
  );
}
