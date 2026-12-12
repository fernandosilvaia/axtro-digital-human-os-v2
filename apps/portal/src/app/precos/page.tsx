import Link from "next/link";

import { formatUsdCents, PLAN_CATALOG, PLAN_ORDER } from "@/lib/billing/plans";
import { createPageMetadata } from "@/lib/site";
import "../public-polish.css";

export const metadata = createPageMetadata({
  title: "Preços, Axtro Closer AI Human",
  description: "Planos do Axtro Closer AI Human com conversas de vídeo incluídas por mês e uso adicional transparente.",
  path: "/precos",
});

const PLAN_PITCHES: Record<string, string> = {
  piloto: "Para experimentar o atendimento com os primeiros clientes.",
  crescimento: "Para equipes que apresentam produtos toda semana.",
  escala: "Para equipes com várias agentes e maior volume de chamadas.",
};

export default function PricingPage() {
  return (
    <main className="closer-public pricing-page">
      <nav className="pricing-nav" aria-label="Navegação de planos">
        <Link href="/" className="brand-lockup" aria-label="Axtro Closer AI Human, início">
          <span className="brand-mark" aria-hidden="true">A</span>
          <span>
            <span className="brand-word">Axtro</span>
            <span className="brand-subword">Closer AI Human</span>
          </span>
        </Link>
        <Link href="/login" className="btn btn-ghost">Entrar</Link>
      </nav>
      <header className="pricing-header">
        <span className="section-kicker">Planos e preços</span>
        <h1>Planos de conversas em vídeo</h1>
        <p>
          A mensalidade inclui conversas e apresentações na sala Axtro.
          Escolha o volume mensal que faz sentido para sua equipe.
        </p>
      </header>

      <div className="pricing-options">
        {PLAN_ORDER.map((planId) => {
          const plan = PLAN_CATALOG[planId];
          return (
            <section key={plan.id} className="pricing-plan" data-featured={planId === "crescimento"} aria-labelledby={plan.id}>
              <header>
                <h2 id={plan.id}>{plan.name}</h2>
                {planId === "crescimento" && <span>Recomendado</span>}
              </header>
              <p>{PLAN_PITCHES[planId]}</p>
              <div className="pricing-amount">
                <strong>{formatUsdCents(plan.priceUsdCents)}</strong>
                <span>/mês</span>
              </div>
              <div className="pricing-allowance">
                <strong>{plan.includedConversationsPerMonth} conversas de vídeo</strong> incluídas por mês
                <p>{formatUsdCents(plan.overageUsdCentsPerConversation)} por conversa extra, quando autorizada</p>
              </div>
              <Link href="/signup" className="btn" aria-describedby={plan.id}>Começar</Link>
            </section>
          );
        })}
      </div>

      <div className="pricing-terms">
        <section>
          <h2>Em todos os planos</h2>
          <p>Agentes, fontes de conhecimento e painel de uso e custos registrados. O vídeo precisa ser ativado na conta.</p>
          <p>Zoom, Meet e Teams ainda indisponíveis. Reuniões externas exigem consentimento individual por participante.</p>
        </section>
        <section>
          <h2>Como funciona a cobrança</h2>
          <p>Crie a conta sem cartão e assine em Configurações. Preços em dólar americano. Troque ou cancele o plano a qualquer momento, sem multa.</p>
          <p>Ao atingir o limite mensal, novas chamadas podem ficar indisponíveis mesmo quando há um preço para uso adicional.</p>
        </section>
      </div>
      <footer className="pricing-contact">
        <span>Precisa de outro volume ou de um contrato anual?</span>
        <a href="mailto:fernando@axtroai.com?subject=Plano%20sob%20medida">Fale com a equipe</a>
      </footer>
    </main>
  );
}
