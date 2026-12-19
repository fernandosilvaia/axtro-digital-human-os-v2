"use client";

import { useState } from "react";
import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ImplementationRequest } from "./precos/implantacao";
import { fill, formatMoney, HTML_LANG, type Locale, type Market } from "../lib/i18n/region";
import { pricing as en } from "./i18n/en";
import { pricing as es } from "./i18n/es";

import { CATALOG, startingPrice } from "../lib/lia/offer";

// D-V2-254. O site mostra só o preço de entrada de cada país. A tabela completa,
// a implantação e a Operação dedicada saem na proposta, depois da demonstração.
const pt = {
  kicker: { br: "Planos e preços · Brasil", latam: "Planos e preços · Dólar", us: "Planos e preços · Dólar" },
  heading: "Quanto custa ter a Lia na sua equipe?",
  intro: "Você paga pelo volume que usar. O valor exato sai na proposta, depois de ver a Lia respondendo às objeções dos seus clientes.",
  perMonth: "/ mês",
  from: {
    title: "Planos a partir de",
    setup: "mais implantação única",
    includes: [
      "Uma agente de IA em vídeo configurada com a sua oferta",
      "Roteiro, respostas aprovadas e ensaio com a sua equipe",
      "Painel com as conversas e o uso do mês",
    ],
    book: "Agendar demonstração",
    note: "30 minutos com um especialista, sem compromisso de compra.",
  },
  factors: {
    title: "O que define o seu plano",
    items: [
      "Quantas conversas por mês",
      "Duração de cada conversa",
      "Cargos da agente: closer, SDR, sucesso do cliente ou onboarding",
      "Idiomas e integração com o seu CRM",
    ],
    dedicated: "Volume alto, avatar e voz da sua marca: a Operação dedicada é montada sob proposta.",
  },
  steps: {
    title: "Como funciona a contratação",
    items: [
      ["Demonstração", "Um especialista mostra a Lia respondendo às objeções dos seus clientes."],
      ["Proposta", "Você recebe o plano do seu volume, com o valor exato e a implantação."],
      ["Início", "Aprovada a proposta, você paga a implantação e a primeira mensalidade, e começamos o roteiro."],
    ] as [string, string][],
  },
  legal: "Valor de referência do plano de entrada, sujeito à validação técnica e à disponibilidade de vídeo. O plano de entrada pode exibir a marca do fornecedor. O valor final depende do volume e sai na proposta. O site não faz cobrança automática.",
  region: {
    br: "Preços em reais para empresas no Brasil.",
    latam: "Preços em dólar americano para a América Latina. Impostos locais não estão incluídos.",
    us: "Preços em dólar americano. Impostos não estão incluídos.",
  },
  calc: {
    kicker: "Simulador",
    title: "Quantas vendas pagam a agente?",
    margin: "Margem por venda ({currency})",
    note: "Use o valor que sobra de cada venda após os custos variáveis. O número fica neste navegador.",
    entry: "Plano de entrada",
    monthly: "{price} por mês",
    cover: ["Para cobrir a mensalidade de entrada, bastam ", " por mês."] as [string, string],
    invalid: { BRL: "Informe a margem em reais inteiros, acima de zero.", USD: "Informe a margem em dólares inteiros, acima de zero." },
    balance: "É uma conta de equilíbrio. Não há garantia de vendas. Volumes maiores têm valor próprio na proposta.",
    sale: "{count} venda adicional",
    sales: "{count} vendas adicionais",
    ask: "Quero ver a Lia na minha oferta →",
  },
};
export type PricingCopy = typeof pt;
const copy: Record<Locale, PricingCopy> = { pt, en, es };

const DEFAULT_MARGIN: Record<Market, string> = { br: "500", latam: "100", us: "500" };

export function Brasil({ pricing = false, locale = "pt", market = "br" }: { pricing?: boolean, locale?: Locale, market?: Market }) {
  const t = copy[locale];
  const from = startingPrice(market);
  const currency = CATALOG[market].currency;
  const money = (value: number) => formatMoney(value, market, locale);
  const [margin, setMargin] = useState(DEFAULT_MARGIN[market]);
  const validMargin = /^\d{1,7}$/.test(margin) && Number(margin) > 0;
  const needed = validMargin ? Math.ceil(from / Number(margin)) : 0;
  const sales = fill(needed === 1 ? t.calc.sale : t.calc.sales, { count: needed.toLocaleString(HTML_LANG[locale]) });

  return (
    <div className="br-pilot">
      <section id="implantacao" aria-labelledby={pricing ? "pricing-title" : "br-heading"}>
        {!pricing && <>
          <span className="section-kicker">{t.kicker[market]}</span>
          <h2 id="br-heading">{t.heading}</h2>
        </>}
        <p className="br-intro">{t.intro}</p>
        <RevealOnScroll className="br-options br-from">
          <article data-fit="true">
            <h3>{t.from.title}</h3>
            <p className="br-price"><b>{money(from)}</b> {t.perMonth}</p>
            <p className="br-setup">{t.from.setup}</p>
            <ul>{t.from.includes.map(item => <li key={item}>{item}</li>)}</ul>
            <a href="#agendar" data-contact="specialist" className="btn btn-ghost">{t.from.book}</a>
            <p className="br-note">{t.from.note}</p>
          </article>
          <article>
            <h3>{t.factors.title}</h3>
            <ul>{t.factors.items.map(item => <li key={item}>{item}</li>)}</ul>
            <p className="br-note">{t.factors.dedicated}</p>
          </article>
          <article>
            <h3>{t.steps.title}</h3>
            <ol>
              {t.steps.items.map(([title, text], index) => (
                <li key={title}><b>{String(index + 1).padStart(2, "0")}</b><span><strong>{title}.</strong> {text}</span></li>
              ))}
            </ol>
          </article>
        </RevealOnScroll>
        <p className="br-legal">{t.region[market]} {t.legal}</p>
      </section>
      <section id="simular" className="br-calc" aria-labelledby="br-calc-title">
        <div>
          <span className="section-kicker">{t.calc.kicker}</span>
          <h2 id="br-calc-title">{t.calc.title}</h2>
          <label>{fill(t.calc.margin, { currency: currency === "BRL" ? "R$" : "US$" })}
            <input inputMode="numeric" maxLength={7} value={margin} aria-invalid={!validMargin}
              onChange={event => setMargin(event.target.value)} />
          </label>
          <p>{t.calc.note}</p>
        </div>
        <div className="br-result" aria-live="polite" aria-atomic="true">
          <span>{t.calc.entry}</span>
          <h3>{fill(t.calc.monthly, { price: money(from) })}</h3>
          {validMargin
            ? <p>{t.calc.cover[0]}<strong>{sales}</strong>{t.calc.cover[1]}</p>
            : <p>{t.calc.invalid[currency]}</p>}
          <p>{t.calc.balance}</p>
          <a className="text-link" href="#agendar" data-contact="specialist">{t.calc.ask}</a>
        </div>
      </section>
      <ImplementationRequest locale={locale} market={market} />
    </div>
  );
}
