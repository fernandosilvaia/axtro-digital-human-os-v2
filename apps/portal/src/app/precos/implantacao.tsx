"use client";

import { ContactForm } from "../contato/form";

export function ImplementationRequest({ plan }: { plan?: string | undefined }) {
  return (
    <section id="agendar" className="br-meeting" aria-labelledby="meeting-title">
      <div>
        <span className="section-kicker">Reunião com a Axtro</span>
        <h2 id="meeting-title">Traga a pergunta que mais trava suas vendas.</h2>
        <p>Peça um teste ao vivo em português. Na reunião, você faz o papel do cliente e testa como a agente lida com uma objeção.</p>
        <ol>
          <li>Escolha uma data ou peça só as informações.</li>
          <li>Nossa equipe confirma o horário e o formato por e-mail.</li>
          <li>No teste, use um exemplo fictício, sem dados de clientes.</li>
        </ol>
        <p>Sem cartão ou compromisso de compra. O pedido não reserva um horário automaticamente.</p>
        {plan && <p className="br-chosen">Interesse selecionado · <strong>{plan}</strong></p>}
      </div>
      <div>
        <ContactForm key={plan ?? "none"} plan={plan} />
        <noscript><a href="mailto:fernando@axtroai.com?subject=Proposta%20Axtro%20Closer&amp;body=Gostaria%20de%20uma%20proposta.">Abrir pedido no e-mail</a></noscript>
      </div>
    </section>
  );
}
