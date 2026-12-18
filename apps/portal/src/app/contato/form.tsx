"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import { requestContact } from "./action";
import { contact, hours, normalizePhone, preferredDates } from "./contract";
import styles from "./form.module.css";

export function ContactForm({ plan }: { plan?: string | undefined }) {
  const [status, submit, pending] = useActionState(requestContact, "idle");
  const [dates, setDates] = useState<ReturnType<typeof preferredDates>>();
  const [test, setTest] = useState(!plan);
  const [consent, setConsent] = useState(false);
  const [values, setValues] = useState({ name: "", company: "", email: "", phone: "", date: "", period: "" });
  const changeIntent = useCallback((next: boolean) => {
    if (pending || status === "accepted" || next === test) return;
    setConsent(false);
    setTest(next);
  }, [test, pending, status]);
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
  const invalidDay = values.date && [0, 6].includes(new Date(values.date).getUTCDay());
  const invalidPhone = values.phone && !normalizePhone(values.phone);
  const manual = <a href={`mailto:${contact}?subject=Closer%20Brasil`}>{contact}</a>;
  if (status === "accepted") {
    return (
      <div className={styles.card} role="status">
        <strong>{test ? "Pedido de horário enviado." : "Pedido enviado."}</strong>
        <span>{test ? "A equipe da Axtro vai conferir o horário e entrar em contato para confirmar a conversa." :
          "A equipe da Axtro poderá responder pelo e-mail que você informou."}</span>
      </div>
    );
  }
  return (
    <form className={styles.card} action={submit} aria-label="Contato com a Axtro">
      <fieldset disabled={!dates || pending}>
        <legend>O que você procura?</legend>
        <div className={styles.pair}>
          <label className={styles.choice}>
            <input type="radio" name="intent" value="test" checked={test} onChange={() => changeIntent(true)} />Com especialista
          </label>
          <label className={styles.choice}>
            <input type="radio" name="intent" value="info" checked={!test} onChange={() => changeIntent(false)} />{plan ? "Proposta" : "Informações"}
          </label>
        </div>
        {plan && <input type="hidden" name="plan" value={plan} />}
        <input name="website" className={styles.trap} aria-hidden="true" tabIndex={-1} autoComplete="off" />
        <label>Seu nome<input {...input("name")} autoComplete="name" minLength={2} maxLength={80} /></label>
        <div className={styles.pair}>
          <label>E-mail de contato<input {...input("email")} type="email" autoComplete="email" maxLength={254} /></label>
          {test ? <label>Telefone com DDD<input {...input("phone")} type="tel" autoComplete="tel"
              maxLength={25} placeholder="(11) 91234-5678" aria-invalid={!!invalidPhone} /></label>
            : <label>Empresa<input {...input("company")} autoComplete="organization" maxLength={100} /></label>}
        </div>
        {test && (
          <>
            <div className={styles.pair}>
              <label>Data preferida<input {...input("date")} type="date" {...dates} /></label>
              <label>Horário preferido<select {...input("period")}>
                <option value="">Escolha</option>
                {hours.map(hour => <option value={hour} key={hour}>{hour}</option>)}
              </select></label>
            </div>
            {invalidDay && <span role="alert">Escolha um dia de segunda a sexta.</span>}
            {invalidPhone && <span className={styles.hint}>Informe o DDD e o número. Para outros países, comece com + e o código do país.</span>}
            <span className={styles.hint}>Segunda a sexta, horário de Brasília. Um especialista da Axtro confirma a disponibilidade por e-mail.</span>
          </>
        )}
        <label className={styles.permission}>
          <input type="checkbox" name="consent" value="contact" checked={consent} onChange={event => setConsent(event.target.checked)} required />
          <span>Autorizo a Axtro a responder a este pedido {test ? "por e-mail ou telefone" : "por e-mail"}. <a href="/privacidade" target="_blank" rel="noopener">Privacidade</a></span>
        </label>
        <button type="submit" disabled={Boolean(test && (invalidDay || invalidPhone))}>{pending ? "Enviando…" : test ? "Pedir horário com especialista" : plan ? "Pedir proposta" : "Pedir informações"}</button>
      </fieldset>
      <div role="status" aria-live="polite" className={styles.feedback}>
        {!pending && status === "invalid" && "Revise seus dados de contato e confira a autorização."}
        {!pending && test && status === "date" && "Escolha um dia de segunda a sexta nos próximos 60 dias, a partir de amanhã, e um horário."}
        {!pending && status === "unavailable" && <>Não foi possível confirmar o envio. Se precisar, escreva para {manual}.</>}
      </div>
    </form>
  );
}
