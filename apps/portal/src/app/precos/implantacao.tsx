"use client";

import { ContactForm } from "../contato/form";
import { fill, type Locale, type Market } from "../../lib/i18n/region";
import { request as en } from "../i18n/en";
import { request as es } from "../i18n/es";

const pt = {
  pilot: { br: "Piloto Brasil · {plan}", latam: "Piloto · {plan}", us: "Piloto · {plan}" },
  advance: "Como quer avançar?",
  choose: "Receba a proposta por e-mail ou escolha um horário livre para conversar com um especialista.",
  noMeeting: "Sem reunião obrigatória. Pedir a proposta não gera assinatura nem cobrança.",
  specialist: "Especialista da Axtro",
  when: "Quando podemos ligar?",
  help: "Em 30 minutos, um especialista da Axtro ajuda a escolher o plano e mostra como a Lia pode responder às objeções dos seus clientes.",
  slot: "Escolha um horário de Brasília. Ligamos para o número informado, sem compromisso de compra.",
  mail: "Abrir pedido no e-mail",
};
export type RequestCopy = typeof pt;
const copy: Record<Locale, RequestCopy> = { pt, en, es };

export function ImplementationRequest({ plan, planLabel, locale = "pt", market = "br" }: {
  plan?: string | undefined, planLabel?: string | undefined, locale?: Locale, market?: Market,
}) {
  const t = copy[locale];
  return (
    <section id="agendar" className="br-meeting" aria-labelledby="meeting-title">
      <div>
        {plan ? <>
          <span className="section-kicker">{fill(t.pilot[market], { plan: planLabel ?? plan })}</span>
          <h2 id="meeting-title">{t.advance}</h2>
          <p>{t.choose}</p>
          <p className="br-chosen">{t.noMeeting}</p>
        </> : <>
          <span className="section-kicker">{t.specialist}</span>
          <h2 id="meeting-title">{t.when}</h2>
          <p>{t.help}</p>
          <p className="br-chosen">{t.slot}</p>
        </>}
      </div>
      <div>
        <ContactForm key={plan ?? "none"} plan={plan} locale={locale} market={market} />
        <noscript><a href="mailto:fernando@axtroai.com?subject=Proposta%20Axtro%20Closer&amp;body=Gostaria%20de%20uma%20proposta.">{t.mail}</a></noscript>
      </div>
    </section>
  );
}
