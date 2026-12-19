import { RevealOnScroll } from "@/components/reveal-on-scroll";
import type { Locale } from "../lib/i18n/region";
import { flow as en } from "./i18n/en";
import { flow as es } from "./i18n/es";
import "./fluxo.css";

const drawings = [
  "M32 34h32a6 6 0 0 1 6 6v15a6 6 0 0 1-6 6H46l-11 8v-8h-3a6 6 0 0 1-6-6V40a6 6 0 0 1 6-6ZM36 44h24M36 51h15",
  "M25 46v4m7-11v18m8-25v32m8-40v48m8-35v22m8-27v32m7-22v12",
  "M23 65c1-10 8-16 18-16s17 6 18 16M41 28a8 8 0 1 0 0 16 8 8 0 1 0 0-16ZM56 41h17m-7-7 7 7-7 7",
] as const;

const pt = {
  kicker: "Como funciona · Exemplo de conversa",
  title: ["Antes do desconto, ", "uma pergunta."],
  lead: "A Lia entende a comparação, explica a diferença e pede uma decisão.",
  turns: [
    ["Cliente", "Recebi uma proposta mais barata."],
    ["Agente de IA", "Nessa proposta, quem vai instalar o sistema e treinar a sua equipe?"],
    ["Lia · IA", "Aqui, a instalação e o treinamento já estão incluídos. Vamos começar com esse plano?"],
  ],
};
export type FlowCopy = typeof pt;
const copy: Record<Locale, FlowCopy> = { pt, en, es };

export function SalesFlow({ locale = "pt" }: { locale?: Locale }) {
  const t = copy[locale];
  const turns = t.turns.map(([role, line], index) => ({ role, line, drawing: drawings[index] }));
  return (
    <section className="landing-section sales-flow" id="como-funciona" aria-labelledby="closer-flow-title">
      <RevealOnScroll className="section-heading closer-section-heading">
        <span className="section-kicker">{t.kicker}</span>
        <h2 id="closer-flow-title">{t.title[0]}<em>{t.title[1]}</em></h2>
        <p>{t.lead}</p>
      </RevealOnScroll>
      <RevealOnScroll className="sales-flow-story">
        <ol role="list">
          {turns.map(({ role, line, drawing }, index) => (
            <li key={role}>
              <svg className="sales-flow-mark" aria-hidden="true" viewBox="0 0 96 96" fill="none" stroke="currentColor">
                <circle cx="48" cy="48" r="47" strokeOpacity=".28" />
                <circle cx="48" cy="48" r="41" strokeOpacity=".45" strokeDasharray="1 6.15" />
                <path pathLength="1" d={drawing} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {index < turns.length - 1 && (
                <svg className="sales-flow-link" aria-hidden="true" viewBox="0 0 240 56" preserveAspectRatio="none">
                  <path pathLength="1" fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke"
                    d="M0 28h60c16 0 16-10 26-10s10 21 18 21 8-34 16-34 8 46 16 46 8-33 16-33 8 10 24 10h64" />
                </svg>
              )}
              <div>
                <h3><span aria-hidden="true">0{index + 1} / </span>{role}</h3>
                <p>“{line}”</p>
              </div>
            </li>
          ))}
        </ol>
      </RevealOnScroll>
    </section>
  );
}
