"use client";

import { ContactForm } from "../contato/form";
import type { Locale, Market } from "../../lib/i18n/region";
import { request as en } from "../i18n/en";
import { request as es } from "../i18n/es";

// D-V2-254. O pedido abaixo dos preços é a demonstração. A proposta, com o
// valor exato, vem depois dela.
const pt = {
  specialist: "Demonstração com especialista",
  when: "Quando podemos ligar?",
  help: "Em 30 minutos, um especialista mostra a Lia respondendo às objeções dos seus clientes e dimensiona o plano do seu volume. Depois, você recebe a proposta com o valor exato.",
  slot: "Escolha um horário de Brasília. Ligamos para o número informado, sem compromisso de compra.",
  mail: "Abrir pedido no e-mail",
};
export type RequestCopy = typeof pt;
const copy: Record<Locale, RequestCopy> = { pt, en, es };

export function ImplementationRequest({ locale = "pt", market = "br" }: { locale?: Locale, market?: Market }) {
  const t = copy[locale];
  return (
    <section id="agendar" className="br-meeting" aria-labelledby="meeting-title">
      <div>
        <span className="section-kicker">{t.specialist}</span>
        <h2 id="meeting-title">{t.when}</h2>
        <p>{t.help}</p>
        <p className="br-chosen">{t.slot}</p>
      </div>
      <div>
        <ContactForm locale={locale} market={market} />
        <noscript><a href="mailto:fernando@axtroai.com?subject=Proposta%20Axtro%20Closer&amp;body=Gostaria%20de%20uma%20proposta.">{t.mail}</a></noscript>
      </div>
    </section>
  );
}
