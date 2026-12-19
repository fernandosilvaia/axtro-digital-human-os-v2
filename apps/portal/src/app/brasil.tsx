"use client";

import { useState } from "react";
import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ImplementationRequest } from "./precos/implantacao";
import { fill, formatMoney, HTML_LANG, type Locale, type Market } from "../lib/i18n/region";
import { pricing as en } from "./i18n/en";
import { pricing as es } from "./i18n/es";

import { SETUP, OFFERS, recommendOffer, CATALOG, CUSTOM, DEDICATED } from "../lib/lia/offer";

const pt = {
  kicker: { br: "Piloto Brasil · Preços em reais", latam: "Piloto · Preços em dólar", us: "Piloto · Preços em dólar" },
  heading: "Quantas conversas você quer testar?",
  intro: ["Comece com uma agente, um produto e uma conversa por vez. A implantação de ", "{setup}, uma única vez", ", inclui roteiro, respostas aprovadas e um ensaio com a equipe."] as [string, string, string],
  names: { Essencial: "Essencial", Comercial: "Comercial", Equipe: "Equipe" },
  purposes: { Essencial: "Primeiras conversas", Comercial: "Demonstrações semanais", Equipe: "Atendimento frequente" },
  yours: "Seu cenário",
  initial: "Exemplo inicial",
  perMonth: "/ mês",
  calls: "{calls} conversas por mês",
  upTo: "de até {minutes} minutos cada",
  firstMonth: "1º mês com implantação",
  ask: "Pedir proposta {plan}",
  legal: "Valores de referência para piloto por proposta, sujeito à validação técnica e à disponibilidade de vídeo. O Essencial pode exibir a marca do fornecedor. Integrações, reuniões mais longas e volume adicional têm orçamento próprio. Sem cobrança automática no piloto.",
  region: {
    br: "Preços em reais para empresas no Brasil.",
    latam: "Preços em dólar americano para a América Latina. Impostos locais não estão incluídos.",
    us: "Preços em dólar americano. Impostos não estão incluídos.",
  },
  dedicated: {
    name: "Operação dedicada",
    tag: "Depois do piloto",
    purpose: "Para quem já validou a agente e quer atendimento todos os dias, com a identidade da empresa.",
    minutes: "{minutes} minutos por mês",
    meeting: "Reuniões de até {minutes} minutos",
    identity: "Avatar e voz próprios, com autorização de imagem e voz",
    extra: "Minuto adicional por {price}",
    setup: "Implantação única de {price}",
    cta: "Quero a Operação dedicada",
  },
  calc: {
    kicker: "Simulador",
    title: "Quantas vendas cobrem o plano?",
    calls: "Conversas por mês",
    over: "Mais de 70",
    length: "Duração por conversa",
    lengths: ["Até 5 minutos", "Até 7 minutos", "Mais de 7 minutos"],
    margin: "Margem por venda ({currency})",
    note: "Use o valor que sobra de cada venda após os custos variáveis. Os números da simulação ficam neste navegador.",
    fit: "Menor plano que atende · {plan}",
    monthly: "{price} por mês",
    cover: ["Para cobrir a mensalidade, você precisa de ", " por mês."],
    first: ["Primeiro mês com implantação de {setup}. Para cobrir {total}, conte com ", "."] as [string, string],
    invalid: { BRL: "Informe a margem em reais inteiros, acima de zero.", USD: "Informe a margem em dólares inteiros, acima de zero." },
    balance: "É uma conta de equilíbrio. Não há garantia de vendas.",
    sale: "{count} venda adicional",
    sales: "{count} vendas adicionais",
    custom: "Projeto sob medida",
    sizing: "Vamos dimensionar juntos.",
    beyond: "O volume ou a duração excede o piloto padrão. A Operação dedicada cobre até {minutes} minutos por mês. Para outros cenários, a equipe avalia sua operação antes de estimar um preço.",
    ask: "Quero uma proposta para este cenário →",
  },
};
export type PricingCopy = typeof pt;
const copy: Record<Locale, PricingCopy> = { pt, en, es };

const DEFAULT_MARGIN: Record<Market, string> = { br: "500", latam: "100", us: "500" };

export function Brasil({ pricing = false, locale = "pt", market = "br" }: { pricing?: boolean, locale?: Locale, market?: Market }) {
  const t = copy[locale];
  const table = CATALOG[market];
  const setup = market === "br" ? SETUP : table.setup;
  const money = (value: number) => formatMoney(value, market, locale);
  const count = (value: number) => value.toLocaleString(HTML_LANG[locale]);
  const [calls, setCalls] = useState(15);
  const [edited, setEdited] = useState(false);
  const [minutes, setMinutes] = useState(5);
  const [margin, setMargin] = useState(DEFAULT_MARGIN[market]);
  const [chosen, setChosen] = useState<string>();
  const offer = recommendOffer(calls, minutes);
  const validMargin = /^\d{1,7}$/.test(margin) && Number(margin) > 0;
  const sales = (total: number) => {
    const needed = Math.ceil(total / Number(margin));
    return fill(needed === 1 ? t.calc.sale : t.calc.sales, { count: count(needed) });
  };
  const label = (plan: string | undefined) => !plan ? undefined
    : plan === DEDICATED ? t.dedicated.name : plan === CUSTOM ? t.calc.custom
    : t.names[plan as keyof typeof t.names] ?? plan;

  return (
    <div className="br-pilot">
      <section id="implantacao" aria-labelledby={pricing ? "pricing-title" : "br-heading"}>
        {!pricing && <>
          <span className="section-kicker">{t.kicker[market]}</span>
          <h2 id="br-heading">{t.heading}</h2>
        </>}
        <p className="br-intro">{t.intro[0]}<strong>{fill(t.intro[1], { setup: money(setup) })}</strong>{t.intro[2]}</p>
        <RevealOnScroll className="br-options">
          {OFFERS.map(item => (
            <article key={item.name} data-fit={item === offer}>
              <div><h3>{t.names[item.name]}</h3>{item === offer && <span>{edited ? t.yours : t.initial}</span>}</div>
              <p>{t.purposes[item.name]}</p>
              <p className="br-price"><b>{money(table.monthly[item.name])}</b> {t.perMonth}</p>
              <p><strong>{fill(t.calls, { calls: item.calls })}</strong><br />{fill(t.upTo, { minutes: item.minutes })}</p>
              <p>{t.firstMonth}<br /><strong>{money(table.monthly[item.name] + setup)}</strong></p>
              <a href="#agendar" data-contact="proposal" className="btn btn-ghost" onClick={() => setChosen(item.name)}>{fill(t.ask, { plan: t.names[item.name] })}</a>
            </article>
          ))}
        </RevealOnScroll>
        <RevealOnScroll className="br-dedicated">
          <article>
            <div>
              <span>{t.dedicated.tag}</span>
              <h3>{t.dedicated.name}</h3>
              <p>{t.dedicated.purpose}</p>
              <p className="br-price"><b>{money(table.dedicated.monthly)}</b> {t.perMonth}</p>
            </div>
            <div>
              <ul>
                <li>{fill(t.dedicated.minutes, { minutes: count(table.dedicated.minutes) })}</li>
                <li>{fill(t.dedicated.meeting, { minutes: table.dedicated.meetingMinutes })}</li>
                <li>{t.dedicated.identity}</li>
                <li>{fill(t.dedicated.extra, { price: money(table.dedicated.extraMinute) })}</li>
                <li>{fill(t.dedicated.setup, { price: money(table.dedicated.setup) })}</li>
              </ul>
              <a href="#agendar" data-contact="proposal" className="btn btn-ghost" onClick={() => setChosen(DEDICATED)}>{t.dedicated.cta}</a>
            </div>
          </article>
        </RevealOnScroll>
        <p className="br-legal">{t.region[market]} {t.legal}</p>
      </section>
      <section id="simular" className="br-calc" aria-labelledby="br-calc-title">
        <div>
          <span className="section-kicker">{t.calc.kicker}</span>
          <h2 id="br-calc-title">{t.calc.title}</h2>
          <label htmlFor="br-calls">{t.calc.calls} <b>{calls === 71 ? t.calc.over : calls}</b></label>
          <input type="range" id="br-calls" min="1" max="71" value={calls}
            aria-valuetext={calls === 71 ? t.calc.over : String(calls)}
            onChange={event => { setCalls(Number(event.target.value)); setEdited(true); }} />
          <div className="br-fields">
            <label>{t.calc.length}
              <select value={minutes} onChange={event => { setMinutes(Number(event.target.value)); setEdited(true); }}>
                <option value={5}>{t.calc.lengths[0]}</option>
                <option value={7}>{t.calc.lengths[1]}</option>
                <option value={8}>{t.calc.lengths[2]}</option>
              </select>
            </label>
            <label>{fill(t.calc.margin, { currency: table.currency === "BRL" ? "R$" : "US$" })}
              <input inputMode="numeric" maxLength={7} value={margin} aria-invalid={!validMargin}
                onChange={event => setMargin(event.target.value)} />
            </label>
          </div>
          <p>{t.calc.note}</p>
        </div>
        <div className="br-result" aria-live="polite" aria-atomic="true">
          {offer ? <>
            <span>{fill(t.calc.fit, { plan: t.names[offer.name] })}</span>
            <h3>{fill(t.calc.monthly, { price: money(table.monthly[offer.name]) })}</h3>
            {validMargin ? <>
              <p>{t.calc.cover[0]}<strong>{sales(table.monthly[offer.name])}</strong>{t.calc.cover[1]}</p>
              <p>{fill(t.calc.first[0], { setup: money(setup), total: money(table.monthly[offer.name] + setup) })}<strong>{sales(table.monthly[offer.name] + setup)}</strong>{t.calc.first[1]}</p>
            </> : <p>{t.calc.invalid[table.currency]}</p>}
            <p>{t.calc.balance}</p>
          </> : <>
            <span>{t.calc.custom}</span>
            <h3>{t.calc.sizing}</h3>
            <p>{fill(t.calc.beyond, { minutes: count(table.dedicated.minutes) })}</p>
          </>}
          <a className="text-link" href="#agendar" data-contact="proposal" onClick={() => setChosen(offer?.name ?? CUSTOM)}>{t.calc.ask}</a>
        </div>
      </section>
      <ImplementationRequest plan={chosen} planLabel={label(chosen)} locale={locale} market={market} />
    </div>
  );
}
