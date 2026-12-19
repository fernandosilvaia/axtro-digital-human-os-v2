"use client";

import { useState } from "react";
import type { Locale } from "../lib/i18n/region";
import { examples as en } from "./i18n/en";
import { examples as es } from "./i18n/es";

const EXAMPLES = [
  {
    sector: "Energia solar",
    question: "Quanto vou economizar por mês?",
    answer: "A estimativa depende do seu consumo e do espaço disponível para os painéis. Quer que eu explique como a equipe faz esse cálculo?",
  },
  {
    sector: "Seguros",
    question: "Posso contratar o seguro agora?",
    answer: "Posso explicar as coberturas. Para cotar e contratar, você precisa falar com um profissional licenciado. Quer conversar com um deles?",
  },
  {
    sector: "Software",
    question: "Dá para trazer os contatos do meu CRM?",
    answer: "Qual CRM você usa hoje? Com essa informação, nossa equipe pode verificar quais dados podem ser importados antes de preparar a proposta.",
  },
];

const pt = { choose: "Escolha um setor", customer: "Cliente", agent: "Agente de IA", list: EXAMPLES };
export type ExamplesCopy = typeof pt;
const copy: Record<Locale, ExamplesCopy> = { pt, en, es };

export function ConversationExamples({ locale = "pt" }: { locale?: Locale }) {
  const t = copy[locale];
  const [index, setIndex] = useState(0);
  const selected = t.list[index] ?? t.list[0]!;

  return (
    <>
      <div className="example-sectors" role="group" aria-label={t.choose}>
        {t.list.map((example, position) => (
          <button type="button" key={example.sector} aria-pressed={position === index} onClick={() => setIndex(position)}>
            {example.sector}
          </button>
        ))}
      </div>
      <dl className="example-dialogue" aria-live="polite" aria-atomic="true">
        <dt>{t.customer}</dt>
        <dd key={selected.question}>{selected.question}</dd>
        <dt>{t.agent}</dt>
        <dd key={selected.answer}>{selected.answer}</dd>
      </dl>
    </>
  );
}
