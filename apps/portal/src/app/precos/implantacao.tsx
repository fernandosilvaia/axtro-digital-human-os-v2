"use client";

import { useEffect, useState } from "react";

const VOLUMES = ["Ainda não sei", "Até 7", "8 a 30", "31 a 85", "86 a 150", "Mais de 150"] as const;
const CONTACT = "fernando@axtroai.com";

export function ImplementationRequest() {
  const [ready, setReady] = useState(false);
  const [volume, setVolume] = useState<string>(VOLUMES[0]);
  const [crm, setCrm] = useState(false);
  // Before hydration the e-mail must not claim an unconfirmed volume or CRM preference.
  useEffect(() => setReady(true), []);
  const subject = "Proposta de implantação do Axtro Closer";
  const body = [
    "Olá, equipe Axtro!",
    "",
    "Gostaria de uma proposta para implantar uma agente de IA em vídeo na minha empresa.",
    ...(volume === VOLUMES[0] ? [] : [`Volume mensal estimado de ${volume.toLowerCase()} conversas.`]),
    ...(crm ? ["Gostaria de avaliar também a integração com meu CRM."] : []),
    "",
    "Como funciona o primeiro teste com a minha equipe?",
  ].join("\r\n");
  const href = `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <section className="implementation" id="implantacao" aria-labelledby="implementation-title">
      <div>
        <span className="section-kicker">Implantação sob proposta</span>
        <h2 id="implementation-title">Sua primeira agente, com o roteiro da sua empresa.</h2>
        <p>O orçamento separa a implantação inicial da mensalidade. Você escolhe o plano depois de definir o volume de conversas.</p>
        <ol>
          <li>Selecionamos um produto e as dúvidas mais comuns dos clientes.</li>
          <li>Montamos o roteiro e testamos as respostas com sua equipe.</li>
          <li>Treinamos os vendedores para assumir a conversa no momento combinado.</li>
        </ol>
      </div>
      <div className="proposal">
        <h3>Peça uma proposta</h3>
        <label htmlFor="monthly-volume">Conversas por mês</label>
        <select id="monthly-volume" disabled={!ready} value={volume} onChange={(event) => setVolume(event.target.value)}>
          {VOLUMES.map((option) => <option key={option}>{option}</option>)}
        </select>
        <label className="proposal-crm">
          <input type="checkbox" disabled={!ready} checked={crm} onChange={(event) => setCrm(event.target.checked)} />
          Incluir avaliação do meu CRM
        </label>
        {crm && <p>A integração depende de análise técnica e orçamento separado.</p>}
        <a className="btn btn-primary" href={href} aria-describedby="proposal-help">Abrir pedido no e-mail</a>
        <p id="proposal-help">Revise a mensagem no seu aplicativo de e-mail antes de enviar. Você também pode escrever para <strong>{CONTACT}</strong>.</p>
      </div>
    </section>
  );
}
