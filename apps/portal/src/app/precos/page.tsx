import { headers } from "next/headers";
import Link from "next/link";

import { createPageMetadata } from "@/lib/site";
import { visitorMarket } from "@/lib/i18n/geo";
import { PRICING_PATH } from "@/lib/i18n/region";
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
  description: "Planos do closer de IA em vídeo a partir de R$ 397 por mês. Veja o que define o valor, simule quantas vendas pagam a agente e agende uma demonstração.",
  path: "/precos",
  languages: PRICING_PATH,
  keywords: ["preço closer de IA", "quanto custa closer de IA", "planos de agente de IA em vídeo", "vendedor de IA preço", "SDR de IA preço"],
});

const PRICING_SCHEMA = pricingSchema("pt", {
  name: "Axtro Closer AI Human, planos do closer de IA em vídeo",
  description: "Agente de IA em vídeo para conversas comerciais, com franquia mensal de conversas, implantação assistida e identificação da IA.",
  home: "Início", pricing: "Preços",
});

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
        <span className="section-kicker">{market === "br" ? "Planos e preços · Brasil" : "Planos e preços"}</span>
        <h1 id="pricing-title">Quantas vendas pagam o seu closer de IA?</h1>
        <p>Os planos começam no preço de entrada abaixo. <a href="#simular">Calcule com sua margem</a> e <a href="#agendar">agende uma demonstração</a> para receber a proposta exata do seu volume.</p>
      </header>
      <Brasil pricing market={market} />
      <div className="pricing-terms">
        <section>
          <h2>Em todos os planos</h2>
          <p>Agentes, fontes de conhecimento e painel de uso. O vídeo precisa ser ativado na conta.</p>
          <p>Zoom, Meet e Teams ainda indisponíveis. Reuniões externas exigem consentimento individual por participante.</p>
        </section>
        <section>
          <h2>Proposta e pagamento</h2>
          <p>O valor do seu plano sai na proposta, na moeda do seu país, depois da demonstração. A implantação é cobrada uma única vez, à parte da mensalidade.</p>
          <p>O site não faz cobrança automática. Criar a conta no portal é gratuito e serve para avaliar a plataforma.</p>
        </section>
      </div>
      <footer className="pricing-contact">
        <span>Precisa de outro volume ou de um contrato anual?</span>
        <a href="mailto:fernando@axtroai.com?subject=Plano%20sob%20medida">Fale com a equipe</a>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(PRICING_SCHEMA) }} />
    </main>
  );
}
