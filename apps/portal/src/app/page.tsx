import Image from "next/image";
import "./public-polish.css";
import "./brasil.css";
import "./studio.css";
import { Studio } from "./studio";
import { SalesFlow } from "./fluxo";
import { Brasil } from "./brasil";
import { LiaPreview } from "./lia";

import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { DemoSubmitButton } from "./demo-button";
import { ConversationExamples } from "./exemplos";
import { isPublicDemoEnabled } from "@/lib/public-demo/server-session";
import { absoluteUrl, createPageMetadata, SITE_NAME } from "@/lib/site";

// Os convites para a demo dependem de configuração de runtime (segredo e trava
// de borda). Renderizar por requisição evita que o build congele esse estado.
export const dynamic = "force-dynamic";

export const metadata = createPageMetadata({
  title: "Axtro Closer AI Human | Closer de IA em vídeo com controle",
  description:
    "Teste uma objeção de venda em português com uma agente de IA em vídeo. Piloto Brasil a partir de R$ 397 por mês e R$ 990 de implantação.",
  path: "/",
});

const DEMO_FAQ_QUESTION = "Como funciona a demonstração?";

const FAQ_ITEMS = [
  {
    question: "O que é o Axtro Closer AI Human?",
    answer:
      "É uma plataforma para criar agentes de IA que apresentam produtos e respondem a dúvidas em vídeo. Cada empresa escolhe as fontes de informação e define os limites da conversa.",
  },
  {
    question: "Estou falando ao vivo com a Lia?",
    answer:
      "Na capa, a conversa da Raissa é um exemplo escrito. Os quatro vídeos da Lia são pré-gravados. Para conversar com a IA em português e fazer perguntas livres, peça um teste ao vivo. A equipe confirma a reunião por e-mail.",
  },
  {
    question: "O closer de IA fecha vendas sozinho?",
    answer:
      "A agente conduz a conversa dentro das permissões da empresa. Propostas e ações dependem das aprovações configuradas. No exemplo de seguro de vida, a IA explica os conceitos e deixa a cotação e a contratação para um profissional licenciado.",
  },
  {
    question: "Como a empresa mantém o controle da conversa?",
    answer:
      "A equipe escolhe os materiais, as permissões e as ações que exigem aprovação. Depois da conversa, pode conferir o que foi registrado com o consentimento do cliente.",
  },
  {
    question: "O que a Axtro faz na implantação?",
    answer:
      "Preparamos o roteiro com sua equipe, organizamos as respostas aprovadas e ensaiamos quando um vendedor deve assumir. No piloto Brasil, a implantação de um produto custa R$ 990 uma única vez, além da mensalidade do plano escolhido.",
  },
  {
    question: "Posso integrar o Closer ao meu CRM?",
    answer:
      "Avaliamos o sistema que você usa, quais dados podem ser enviados e quais ações precisam de aprovação. A proposta detalha o que é viável e quanto custa a integração.",
  },
  {
    question: "Posso escolher a tecnologia do avatar?",
    answer:
      "A disponibilidade de vídeo depende da ativação da conta. A Anam e alternativas de código aberto estão em testes isolados e não são opções de contratação.",
  },
  {
    question: DEMO_FAQ_QUESTION,
    answer:
      "Você explora uma simulação isolada com dados fictícios, sem abrir conta, pagar ou iniciar uma chamada de vídeo. O progresso fica temporariamente neste navegador.",
  },
] as const;

function structuredData(faqItems: readonly (typeof FAQ_ITEMS)[number][]) {
  return [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${absoluteUrl("/")}#organization`,
    name: "Axtro AI",
    url: absoluteUrl("/"),
    logo: absoluteUrl("/icons/icon-512.png"),
    description: "Empresa responsável pelo Axtro Closer AI Human e pelo Axtro Digital Human OS.",
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${absoluteUrl("/")}#website`,
    name: SITE_NAME,
    url: absoluteUrl("/"),
    inLanguage: "pt-BR",
    publisher: { "@id": `${absoluteUrl("/")}#organization` },
    description: "Axtro Closer AI Human: closer de IA em vídeo com contexto autorizado e operação rastreável.",
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${absoluteUrl("/")}#software`,
    name: "Axtro Closer AI Human",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: absoluteUrl("/"),
    image: absoluteUrl("/opengraph-image"),
    inLanguage: "pt-BR",
    publisher: { "@id": `${absoluteUrl("/")}#organization` },
    description: "Closer de IA em vídeo com identificação da IA, fontes autorizadas e supervisão da equipe.",
    featureList: [
      "Experiência de vídeo configurável",
      "Contexto e fontes autorizados",
      "Identificação da inteligência artificial",
      "Registro operacional por conversa",
      "Continuidade com a equipe",
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  },
  ];
}

export default function LandingPage() {
  const demoEnabled = isPublicDemoEnabled();
  // Sem demo disponível, a pergunta sobre ela sai da página e dos dados estruturados.
  const faqItems = demoEnabled ? FAQ_ITEMS : FAQ_ITEMS.filter((item) => item.question !== DEMO_FAQ_QUESTION);
  return (
    <div className="landing landing--closer closer-public">
      <ScrollToHash />
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a className="brand-lockup" href="#top" aria-label="Axtro Closer AI Human, início">
            <span className="brand-mark" aria-hidden="true">A</span>
            <span>
              <span className="brand-word">Axtro</span>
              <span className="brand-subword">Closer AI Human</span>
            </span>
          </a>
          <nav className="landing-nav-links" aria-label="Navegação da página inicial">
            <a href="#como-funciona">Como funciona</a>
            <a href="#sistema">Exemplos</a>
            <a href="#implantacao">Preços</a>
            <a href="#simular">Simular</a>
            <a href="#faq">FAQ</a>
          </nav>
          <nav className="landing-nav-actions" aria-label="Ações de conta">
            <a className="btn btn-ghost btn-small" href="/login">Entrar</a>
            <a className="btn btn-primary btn-small" href="#agendar">Pedir teste <ArrowIcon /></a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero hero-premium closer-hero" aria-labelledby="closer-hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-pulse" /> Closer de IA em vídeo · PT-BR</div>
            <h1 id="closer-hero-title" aria-label="“Achei caro.” E agora?">
              <span>“Achei caro.”</span>{" "}
              <em aria-hidden="true">{"E agora?".split("").map((letter, i) => (
                <span key={i} style={{animationDelay: (180 + i * 42) + "ms"}}>{letter}</span>
              ))}</em>
            </h1>
            <p className="hero-lead">
              Antes de oferecer desconto, descubra o que travou a venda. O Closer da Axtro conversa em vídeo, responde com o que sua equipe aprova e deixa a negociação com seu vendedor.
            </p>
            <div className="hero-ctas hero-ctas-left">
              <a className="btn btn-primary btn-large" href="#agendar">Agendar teste ao vivo <ArrowIcon /></a>
              <a className="btn btn-ghost btn-large" href="#teste">Ver perguntas <ChevronIcon /></a>
            </div>
            <p className="br-anchor"><a href="#implantacao">Piloto Brasil a partir de <strong>R$ 397/mês</strong></a> + R$ 990 de implantação única.</p>
            <div className="hero-proof-row">
              <span><CheckIcon /> IA sempre identificada</span>
              <span><CheckIcon /> Teste assistido, sem cartão</span>
            </div>
          </div>
          <Studio>
            <Image src="/assets/digital-human/raissa-closer-hero.png"
              alt="Raissa no estúdio Axtro, identidade visual da experiência Closer AI Human"
              width={1537} height={1023} sizes="(max-width: 980px) 100vw, (max-width: 1360px) 50vw, 660px" preload />
          </Studio>
        </section>

        <SalesFlow />

        <section className="landing-section studio-test" id="sistema" aria-labelledby="closer-system-title">
          <RevealOnScroll className="section-heading split-heading closer-section-heading">
            <div>
              <span className="section-kicker">Teste guiado · Sem cadastro</span>
              <h2 id="closer-system-title">Qual pergunta seu cliente faria?</h2>
            </div>
            <p>Explore três exemplos de roteiro e ouça a Lia em quatro vídeos pré-gravados. Na reunião ao vivo, a pergunta é sua.</p>
          </RevealOnScroll>
          <div className="studio-examples">
            <RevealOnScroll className="studio-scripts">
              <h3>Escolha o setor</h3>
              <ConversationExamples />
              <a className="text-link" href="/precos#implantacao">Ver planos para a minha empresa <ArrowIcon /></a>
            </RevealOnScroll>
            <RevealOnScroll className="studio-video" delay={90}><LiaPreview /></RevealOnScroll>
          </div>
        </section>

        <section className="insurance-sample" aria-labelledby="sample-title">
          <div className="sample-identity">
            <Image src="/assets/digital-human/mary.webp" alt="" width={64} height={80} />
            <div>
              <span className="section-kicker">Exemplo de atendimento</span>
              <h2 id="sample-title">Seguro de vida com Mary</h2>
            </div>
          </div>
          <p>Faça perguntas sobre Term Life e IUL em uma simulação guiada, sem abrir uma chamada de vídeo.</p>
          <a className="btn btn-ghost" href="/demo/mary">Simular com Mary <ArrowIcon /></a>
        </section>

        <section className="landing-section studio-controls" id="governanca" aria-labelledby="controls-title">
          <RevealOnScroll className="studio-brief">
            <div>
              <span className="section-kicker">O que a implantação inclui</span>
              <h2 id="controls-title">Seu melhor vendedor já sabe o que dizer.</h2>
              <p>Traga uma oferta e as dúvidas que ele ouve toda semana. Juntos, vamos transformar esse repertório no primeiro roteiro da agente.</p>
            </div>
            <ol>
              <li><b>01</b><span><strong>Você aprova as respostas.</strong> Escolhe o que a IA pode explicar e de quais materiais ela pode tirar informações.</span></li>
              <li><b>02</b><span><strong>Sua equipe ensaia.</strong> Testa as perguntas difíceis e decide quando uma pessoa deve assumir.</span></li>
              <li><b>03</b><span><strong>O cliente escolhe continuar.</strong> A agente se identifica como IA e o cliente pode parar a conversa.</span></li>
            </ol>
          </RevealOnScroll>
        </section>

        <Brasil />

        <section className="landing-section faq-section closer-faq-section" id="faq" aria-labelledby="faq-title">
          <RevealOnScroll className="section-heading split-heading closer-section-heading">
            <div>
              <span className="section-kicker">Respostas diretas</span>
              <h2 id="faq-title">O que você precisa saber antes de começar</h2>
            </div>
            <p>
              Entenda o papel da IA, os limites do atendimento e o que fica sob responsabilidade da equipe.
            </p>
          </RevealOnScroll>
          <RevealOnScroll className="faq-list">
            {faqItems.map((item) => (
              <details className="faq-item" key={item.question}>
                <summary>{item.question}<span aria-hidden="true">+</span></summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </RevealOnScroll>
        </section>

        <section className="landing-section closing-section closer-closing-section">
          <RevealOnScroll className="closing-panel closer-closing-panel">
            <div className="closing-panel-mark"><span className="eyebrow-pulse" /> Próxima conversa</div>
            <h2>Que pergunta a sua equipe ouve todo dia?</h2>
            <p>Traga uma objeção para a reunião e veja como a agente responde em português. Use um caso fictício, sem dados de clientes.</p>
            <a className="btn btn-primary btn-large" href="#agendar">Pedir meu teste ao vivo <ArrowIcon /></a>
          </RevealOnScroll>
          <div className="studio-alternate">
            {demoEnabled ? (
              <>
                <p>Prefere explorar o portal por conta própria? Use a simulação com dados fictícios e sem efeitos reais.</p>
                <form action="/demo/start" method="post">
                  <DemoSubmitButton className="btn btn-primary btn-large">Explorar a demonstração <ArrowIcon /></DemoSubmitButton>
                </form>
                <span className="closing-note">Sem cadastro, cartão ou chamada de vídeo.</span>
              </>
            ) : (
              <>
                <p>Prefere configurar sua agente por conta própria? O portal oferece assinaturas em dólar, separadas do piloto Brasil. O vídeo depende de ativação.</p>
                <a className="btn btn-light btn-large" href="/signup">Criar minha conta <ArrowIcon /></a>
                <span className="closing-note">Sem cartão para explorar a plataforma. Você escolhe o plano depois.</span>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="brand-lockup"><span className="brand-mark" aria-hidden="true">A</span><span><span className="brand-word">Axtro</span><span className="brand-subword">Closer AI Human</span></span></div>
        <span>© 2026 Axtro AI</span>
        <a href="/precos">Planos e preços</a>
        <a href="/termos">Termos de Uso</a>
        <a href="/privacidade">Privacidade</a>
        <a href="mailto:fernando@axtroai.com">fernando@axtroai.com</a>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(faqItems)) }} />
    </div>
  );
}

function ArrowIcon() {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h9M8.5 3.5 13 8l-4.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function ChevronIcon() {
  return <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function CheckIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="m3 7 2.3 2.3L11 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
