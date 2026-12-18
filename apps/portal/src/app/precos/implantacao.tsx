"use client";

import { ContactForm } from "../contato/form";

export function ImplementationRequest({ plan }: { plan?: string | undefined }) {
  return (
    <section id="agendar" className="br-meeting" aria-labelledby="meeting-title">
      <div>
        {plan ? <>
          <span className="section-kicker">Piloto Brasil · {plan}</span>
          <h2 id="meeting-title">Como quer avançar?</h2>
          <p>Receba a proposta por e-mail ou escolha um horário livre para conversar com um especialista.</p>
          <p className="br-chosen">Sem reunião obrigatória. Pedir a proposta não gera assinatura nem cobrança.</p>
        </> : <>
          <span className="section-kicker">Especialista da Axtro</span>
          <h2 id="meeting-title">Quando podemos ligar?</h2>
          <p>Em 30 minutos, um especialista da Axtro ajuda a escolher o plano e mostra como a Lia pode responder às objeções dos seus clientes.</p>
          <p className="br-chosen">Escolha um horário de Brasília. Ligamos para o número informado, sem compromisso de compra.</p>
        </>}
      </div>
      <div>
        <ContactForm key={plan ?? "none"} plan={plan} />
        <noscript><a href="mailto:fernando@axtroai.com?subject=Proposta%20Axtro%20Closer&amp;body=Gostaria%20de%20uma%20proposta.">Abrir pedido no e-mail</a></noscript>
      </div>
    </section>
  );
}
