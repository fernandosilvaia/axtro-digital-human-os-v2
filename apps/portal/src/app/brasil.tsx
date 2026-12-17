"use client";

import { useState } from "react";
import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ImplementationRequest } from "./precos/implantacao";

// Solicitação comercial. Não representa limite, reserva ou preço do Stripe.
const SETUP = 990;
const OFFERS = [
  { name: "Essencial", monthly: 397, calls: 15, minutes: 5, purpose: "Primeiras conversas" },
  { name: "Comercial", monthly: 897, calls: 35, minutes: 7, purpose: "Demonstrações semanais" },
  { name: "Equipe", monthly: 1597, calls: 70, minutes: 7, purpose: "Atendimento frequente" },
] as const;
const reais = (value: number) => "R$ " + value.toLocaleString("pt-BR");

export function Brasil({ pricing = false }: { pricing?: boolean }) {
  const [calls, setCalls] = useState(15);
  const [edited, setEdited] = useState(false);
  const [minutes, setMinutes] = useState(5);
  const [margin, setMargin] = useState("500");
  const [chosen, setChosen] = useState<string>();
  const offer = OFFERS.find(item => item.calls >= calls && item.minutes >= minutes);
  const validMargin = /^\d{1,7}$/.test(margin) && Number(margin) > 0;
  const sales = (total: number) => {
    const count = Math.ceil(total / Number(margin));
    return count.toLocaleString("pt-BR") + (count === 1 ? " venda adicional" : " vendas adicionais");
  };

  return (
    <div className="br-pilot">
      <section id="implantacao" aria-labelledby={pricing ? "pricing-title" : "br-heading"}>
        {!pricing && <>
          <span className="section-kicker">Piloto Brasil · Preços em reais</span>
          <h2 id="br-heading">Quantas conversas você quer testar?</h2>
        </>}
        <p className="br-intro">Comece com uma agente, um produto e uma conversa por vez. A implantação de <strong>R$ 990, uma única vez</strong>, inclui roteiro, respostas aprovadas e um ensaio com a equipe.</p>
        <RevealOnScroll className="br-options">
          {OFFERS.map(item => (
            <article key={item.name} data-fit={item === offer}>
              <div><h3>{item.name}</h3>{item === offer && <span>{edited ? "Seu cenário" : "Exemplo inicial"}</span>}</div>
              <p>{item.purpose}</p>
              <p className="br-price"><b>{reais(item.monthly)}</b> / mês</p>
              <p><strong>{item.calls} conversas por mês</strong><br />de até {item.minutes} minutos cada</p>
              <p>1º mês com implantação<br /><strong>{reais(item.monthly + SETUP)}</strong></p>
              <a href="#agendar" className="btn btn-ghost" onClick={() => setChosen(item.name)}>Consultar {item.name}</a>
            </article>
          ))}
        </RevealOnScroll>
        <p className="br-legal">Valores de referência para piloto por proposta, sujeito à validação técnica e à disponibilidade de vídeo. O Essencial pode exibir a marca do fornecedor. Integrações, reuniões mais longas e volume adicional têm orçamento próprio. Sem cobrança automática no piloto.</p>
      </section>
      <section id="simular" className="br-calc" aria-labelledby="br-calc-title">
        <div>
          <span className="section-kicker">Simulador</span>
          <h2 id="br-calc-title">Quantas vendas cobrem o plano?</h2>
          <label htmlFor="br-calls">Conversas por mês <b>{calls === 71 ? "Mais de 70" : calls}</b></label>
          <input type="range" id="br-calls" min="1" max="71" value={calls}
            aria-valuetext={calls === 71 ? "Mais de 70" : String(calls)}
            onChange={event => { setCalls(Number(event.target.value)); setEdited(true); }} />
          <div className="br-fields">
            <label>Duração por conversa
              <select value={minutes} onChange={event => { setMinutes(Number(event.target.value)); setEdited(true); }}>
                <option value={5}>Até 5 minutos</option>
                <option value={7}>Até 7 minutos</option>
                <option value={8}>Mais de 7 minutos</option>
              </select>
            </label>
            <label>Margem por venda (R$)
              <input inputMode="numeric" maxLength={7} value={margin} aria-invalid={!validMargin}
                onChange={event => setMargin(event.target.value)} />
            </label>
          </div>
          <p>Use o valor que sobra de cada venda após os custos variáveis. Os números da simulação ficam neste navegador.</p>
        </div>
        <div className="br-result" aria-live="polite" aria-atomic="true">
          {offer ? <>
            <span>Menor plano que atende · {offer.name}</span>
            <h3>{reais(offer.monthly)} por mês</h3>
            {validMargin ? <>
              <p>Para cobrir a mensalidade, você precisa de <strong>{sales(offer.monthly)}</strong> por mês.</p>
              <p>Primeiro mês com implantação de {reais(SETUP)}. Para cobrir {reais(offer.monthly + SETUP)}, conte com <strong>{sales(offer.monthly + SETUP)}</strong>.</p>
            </> : <p>Informe a margem em reais inteiros, acima de zero.</p>}
            <p>É uma conta de equilíbrio. Não há garantia de vendas.</p>
          </> : <>
            <span>Projeto sob medida</span>
            <h3>Vamos dimensionar juntos.</h3>
            <p>O volume ou a duração excede o piloto padrão. A equipe precisa avaliar sua operação antes de estimar um preço.</p>
          </>}
          <a className="text-link" href="#agendar" onClick={() => setChosen(offer?.name ?? "Sob medida")}>Conversar sobre este cenário →</a>
        </div>
      </section>
      <ImplementationRequest plan={chosen} />
    </div>
  );
}
