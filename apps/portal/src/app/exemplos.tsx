"use client";

import { useState } from "react";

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
] as const;

export function ConversationExamples() {
  const [selected, setSelected] = useState<(typeof EXAMPLES)[number]>(EXAMPLES[0]);

  return (
    <>
      <div className="example-sectors" role="group" aria-label="Escolha um setor">
        {EXAMPLES.map((example) => (
          <button type="button" key={example.sector} aria-pressed={selected === example} onClick={() => setSelected(example)}>
            {example.sector}
          </button>
        ))}
      </div>
      <dl className="example-dialogue" aria-live="polite" aria-atomic="true">
        <dt>Cliente</dt>
        <dd key={selected.question}>{selected.question}</dd>
        <dt>Agente de IA</dt>
        <dd key={selected.answer}>{selected.answer}</dd>
      </dl>
    </>
  );
}
