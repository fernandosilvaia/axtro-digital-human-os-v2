"use client";

import { useActionState, useEffect, useState } from "react";
import { requestContact } from "./action";
import { contact, periods, preferredDates } from "./contract";
import styles from "./form.module.css";

export function ContactForm({ plan }: { plan?: string | undefined }) {
  const [status, submit, pending] = useActionState(requestContact, "idle");
  const [dates, setDates] = useState<ReturnType<typeof preferredDates>>();
  const [test, setTest] = useState(!plan);
  const [consent, setConsent] = useState(false);
  const [values, setValues] = useState({ name: "", company: "", email: "", date: "", period: "" });
  useEffect(() => { setDates(preferredDates(new Date())); }, []);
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
  const manual = <a href={`mailto:${contact}?subject=Closer%20Brasil`}>{contact}</a>;
  if (status === "accepted") {
    return (
      <div className={styles.card} role="status">
        <strong>Pedido aceito pelo serviço de e-mail.</strong>
        <span>{test ? "Aguarde a confirmação do horário pela equipe da Axtro. A reunião ainda não está marcada." :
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
            <input type="radio" name="intent" value="test" checked={test} onChange={() => setTest(true)} />Teste ao vivo
          </label>
          <label className={styles.choice}>
            <input type="radio" name="intent" value="info" checked={!test} onChange={() => setTest(false)} />{plan ? "Proposta" : "Informações"}
          </label>
        </div>
        {plan && <input type="hidden" name="plan" value={plan} />}
        <input name="website" className={styles.trap} aria-hidden="true" tabIndex={-1} autoComplete="off" />
        <div className={styles.pair}>
          <label>Seu nome<input {...input("name")} autoComplete="name" minLength={2} maxLength={80} /></label>
          <label>Empresa<input {...input("company")} autoComplete="organization" maxLength={100} /></label>
        </div>
        <label>E-mail de contato<input {...input("email")} type="email" autoComplete="email" maxLength={254} /></label>
        {test && (
          <>
            <div className={styles.pair}>
              <label>Data preferida<input {...input("date")} type="date" {...dates} /></label>
              <label>Período<select {...input("period")}>
                <option value="">Escolha</option>
                <option value="morning">{periods.morning}</option>
                <option value="afternoon">{periods.afternoon}</option>
              </select></label>
            </div>
            <span className={styles.hint}>Segunda a sexta, horário de Brasília. A equipe confirma a disponibilidade por e-mail.</span>
          </>
        )}
        <label className={styles.permission}>
          <input type="checkbox" name="consent" value="contact" checked={consent} onChange={event => setConsent(event.target.checked)} required />
          <span>Autorizo a Axtro a usar estes dados para responder ao meu pedido por e-mail. <a href="/privacidade" target="_blank" rel="noopener">Privacidade</a></span>
        </label>
        <button type="submit">{pending ? "Enviando…" : test ? "Solicitar teste ao vivo" : plan ? "Pedir proposta" : "Pedir informações"}</button>
      </fieldset>
      <div role="status" aria-live="polite" className={styles.feedback}>
        {!pending && status === "invalid" && "Revise o nome, a empresa e o e-mail. Evite símbolos especiais e confira a autorização de contato."}
        {!pending && test && status === "date" && "Escolha um dia de segunda a sexta nos próximos 60 dias, a partir de amanhã, e um período."}
        {!pending && status === "unavailable" && <>Não foi possível confirmar o envio. Se precisar, escreva para {manual}.</>}
      </div>
    </form>
  );
}
