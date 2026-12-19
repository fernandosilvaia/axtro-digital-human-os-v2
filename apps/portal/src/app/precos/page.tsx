import { headers } from "next/headers";
import Link from "next/link";

import { formatUsdCents, PLAN_CATALOG, PLAN_ORDER } from "@/lib/billing/plans";
import { createPageMetadata } from "@/lib/site";
import { visitorMarket } from "@/lib/i18n/geo";
import { PRICING_PATH } from "@/lib/i18n/region";
import { DEDICATED } from "@/lib/lia/offer";
import { pricingSchema } from "@/lib/seo";
import { Brasil } from "../brasil";
import { CloserMark } from "../brand";
import { LanguageSwitcher } from "../idioma";
import { ScrollToHash } from "@/components/scroll-to-hash";
import "../public-polish.css";
import "../brasil.css";
import "../studio.css";

export const metadata = createPageMetadata({
  title: "Preços do closer de IA em vídeo | Axtro Closer AI Human",
  description: "Planos do closer de IA em vídeo a partir de R$ 397 por mês mais R$ 990 de implantação. Simule quantas vendas pagam o plano e peça sua proposta.",
  path: "/precos",
  languages: PRICING_PATH,
  keywords: ["preço closer de IA", "quanto custa closer de IA", "planos de agente de IA em vídeo", "vendedor de IA preço", "SDR de IA preço"],
});

const PRICING_SCHEMA = pricingSchema("pt", {
  name: "Axtro Closer AI Human, planos do closer de IA em vídeo",
  description: "Agente de IA em vídeo para conversas comerciais, com franquia mensal de conversas, implantação assistida e identificação da IA.",
  names: { Essencial: "Essencial", Comercial: "Comercial", Equipe: "Equipe", [DEDICATED]: DEDICATED },
  home: "Início", pricing: "Preços",
});

const PLAN_PITCHES: Record<string, string> = {
  piloto: "Para experimentar o atendimento com os primeiros clientes.",
  crescimento: "Para equipes que apresentam produtos toda semana.",
  escala: "Para equipes com várias agentes e maior volume de chamadas.",
};

export default async function PricingPage() {
  // Quem lê em português fora do Brasil vê a tabela do próprio país.
  const market = visitorMarket("pt", await headers());
  return (
    <main className="closer-public pricing-page">
      <ScrollToHash />
      <nav className="pricing-nav" aria-label="Navegação de planos">
        <Link href="/" className="brand-lockup" aria-label="Axtro Closer AI Human, início">
          <CloserMark />
          <span>
            <span className="brand-word">Axtro</span>
            <span className="brand-subword">Closer AI Human</span>
          </span>
        </Link>
        <LanguageSwitcher current="pt" paths={PRICING_PATH} remember={false} />
        <Link href="/login" className="btn btn-ghost">Entrar</Link>
      </nav>
      <header className="pricing-header">
        <span className="section-kicker">{market === "br" ? "Piloto Brasil · Planos e preços" : "Piloto · Planos e preços"}</span>
        <h1 id="pricing-title">Quantas vendas cobrem o seu piloto?</h1>
        <p>Veja o custo do primeiro mês, <a href="#simular">calcule com sua margem</a> e <a href="#agendar">peça uma reunião</a> para testar a agente em português na sala Axtro.</p>
      </header>
      <Brasil pricing market={market} />
      <details className="br-usd">
        <summary>Assinaturas em dólar pelo portal</summary>
        <p>Catálogo separado para quem usa o portal por conta própria. As condições do piloto Brasil são negociadas com a equipe e não se aplicam a essas assinaturas.</p>
      <div className="pricing-options">
        {PLAN_ORDER.map((planId) => {
          const plan = PLAN_CATALOG[planId];
          return (
            <section key={plan.id} className="pricing-plan" aria-labelledby={plan.id}>
              <header>
                <h2 id={plan.id}>{plan.name}</h2>
              </header>
              <p>{PLAN_PITCHES[planId]}</p>
              <div className="pricing-amount">
                <strong>{formatUsdCents(plan.priceUsdCents)}</strong>
                <span>/mês</span>
              </div>
              <div className="pricing-allowance">
                <strong>{plan.includedConversationsPerMonth} conversas de vídeo</strong> incluídas por mês
                <p>{formatUsdCents(plan.overageUsdCentsPerConversation)} por conversa extra</p>
              </div>
              <Link href="/signup" className="btn" aria-describedby={plan.id}>Criar conta no portal</Link>
            </section>
          );
        })}
      </div>


      <div className="pricing-terms">
        <section>
          <h2>Em todos os planos</h2>
          <p>Agentes, fontes de conhecimento e painel de uso. O vídeo precisa ser ativado na conta. A implantação assistida é opcional e cobrada à parte.</p>
          <p>Zoom, Meet e Teams ainda indisponíveis. Reuniões externas exigem consentimento individual por participante.</p>
        </section>
        <section>
          <h2>Como funciona a cobrança</h2>
          <p>Crie a conta sem cartão e assine em Configurações. Preços em dólar americano. Troque ou cancele o plano a qualquer momento, sem multa.</p>
          <p>Em assinaturas ativas, cada conversa além do volume incluído pode gerar cobrança automática. A disponibilidade de novas chamadas também depende dos limites da conta.</p>
        </section>
      </div>
      </details>
      <footer className="pricing-contact">
        <span>Precisa de outro volume ou de um contrato anual?</span>
        <a href="mailto:fernando@axtroai.com?subject=Plano%20sob%20medida">Fale com a equipe</a>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(PRICING_SCHEMA) }} />
    </main>
  );
}
