import Image from "next/image";
import "./public-polish.css";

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
    "Veja como uma agente de IA apresenta seu produto em vídeo, tira dúvidas com materiais aprovados e passa a conversa para sua equipe. Solicite uma proposta.",
  path: "/",
});

const OPERATING_STEPS = [
  {
    number: "01",
    title: "Prepare a agente",
    body: "Escolha os materiais que a IA pode consultar, os assuntos que ela pode abordar e quando alguém da equipe deve assumir.",
  },
  {
    number: "02",
    title: "Converse em vídeo",
    body: "Com o vídeo ativado, a agente se identifica como IA. O cliente vê como os dados serão usados e decide se quer participar.",
  },
  {
    number: "03",
    title: "Retome com contexto",
    body: "Consulte o histórico autorizado, confira as ações registradas e retome os pontos que precisam da atenção da sua equipe.",
  },
] as const;

const DEMO_FAQ_QUESTION = "Como funciona a demonstração?";

const FAQ_ITEMS = [
  {
    question: "O que é o Axtro Closer AI Human?",
    answer:
      "É uma plataforma para criar agentes de IA que apresentam produtos e respondem a dúvidas em vídeo. Cada empresa escolhe as fontes de informação e define os limites da conversa.",
  },
  {
    question: "A Raissa é uma pessoa entrando na chamada?",
    answer:
      "Raissa é a apresentadora virtual desta página. A imagem mostra como uma agente pode aparecer. Em uma chamada, o sistema identifica a IA antes da conversa e registra a apresentação.",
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
      "Preparamos o roteiro com sua equipe, organizamos as respostas aprovadas e ensaiamos quando um vendedor deve assumir. A implantação tem orçamento próprio. A mensalidade cobre o uso da plataforma conforme o plano escolhido.",
  },
  {
    question: "Posso integrar o Closer ao meu CRM?",
    answer:
      "Avaliamos o sistema que você usa, quais dados podem ser enviados e quais ações precisam de aprovação. A proposta detalha o que é viável e quanto custa a integração.",
  },
  {
    question: "Posso escolher a tecnologia do avatar?",
    answer:
      "A disponibilidade de vídeo depende da ativação da conta. A Anam e alternativas de código aberto estão em estudo. Ainda não são opções de contratação.",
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
            <a href="#governanca">Controle</a>
            <a href="/precos">Planos</a>
            <a href="#faq">FAQ</a>
          </nav>
          <nav className="landing-nav-actions" aria-label="Ações de conta">
            <a className="btn btn-ghost btn-small" href="/login">Entrar</a>
            <a className="btn btn-primary btn-small" href="/signup">Começar <ArrowIcon /></a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero hero-premium closer-hero" aria-labelledby="closer-hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-pulse" /> Atendimento comercial com IA</div>
            <h1 id="closer-hero-title">Seu cliente pergunta. A IA responde em vídeo.</h1>
            <p className="hero-lead">
              A agente apresenta seu produto com os materiais que você aprova.
              Na implantação, definimos com sua equipe o que ela pode explicar e quando chamar um vendedor.
            </p>
            <div className="hero-ctas hero-ctas-left">
              {demoEnabled ? (
                <form action="/demo/start" method="post">
                  <DemoSubmitButton className="btn btn-primary btn-large">Explorar a demonstração <ArrowIcon /></DemoSubmitButton>
                </form>
              ) : (
                <a className="btn btn-primary btn-large" href="/precos#implantacao">Pedir proposta <ArrowIcon /></a>
              )}
              {demoEnabled ? (
                <a className="btn btn-ghost btn-large" href="/precos#implantacao">Pedir proposta <ArrowIcon /></a>
              ) : (
                <a className="btn btn-ghost btn-large" href="#sistema">Ver exemplos <ChevronIcon /></a>
              )}
            </div>
            <div className="hero-proof-row" role="group" aria-label="Como explorar a plataforma">
              <span><CheckIcon /> IA sempre identificada</span>
              <span><CheckIcon /> Vídeo sujeito à ativação</span>
              {demoEnabled && <span><CheckIcon /> Dados fictícios na demo</span>}
            </div>
          </div>

          <div className="hero-visual closer-hero-visual" role="group" aria-label="Apresentação da Raissa">
            <Image
              className="hero-image closer-hero-image"
              src="/assets/digital-human/raissa-closer-hero.png"
              alt="Raissa no estúdio Axtro, identidade visual da experiência Closer AI Human"
              width={1537}
              height={1023}
              priority
              sizes="(max-width: 980px) 100vw, 58vw"
            />
            <div className="presenter-caption">
              <span className="presenter-name">Raissa</span>
              <span>Apresentadora virtual</span>
              <span className="presenter-badge">IA IDENTIFICADA</span>
            </div>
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

        <section className="landing-section closer-flow-section" id="como-funciona" aria-labelledby="closer-flow-title">
          <RevealOnScroll className="section-heading split-heading closer-section-heading">
            <div>
              <span className="section-kicker">Do interesse à decisão</span>
              <h2 id="closer-flow-title">Como funciona o atendimento</h2>
            </div>
            <p>
              A equipe prepara a conversa e acompanha o resultado. O cliente escolhe o que gostaria de entender.
            </p>
          </RevealOnScroll>
          <div className="closer-flow-grid">
            {OPERATING_STEPS.map((step, index) => (
              <RevealOnScroll key={step.number} delay={index * 90} className="closer-flow-wrap">
                <article className="closer-flow-card">
                  <span className="closer-flow-number">{step.number}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              </RevealOnScroll>
            ))}
          </div>
        </section>

        <section className="landing-section closer-system-section" id="sistema" aria-labelledby="closer-system-title">
          <RevealOnScroll className="closer-system-layout">
            <div className="closer-system-visual">
              <Image
                src="/assets/digital-human/hero-presenter.png"
                alt="Visual do sistema de apresentador digital Axtro em uma interface de operação"
                width={1680}
                height={945}
                sizes="(max-width: 980px) 100vw, 48vw"
              />
              <span className="closer-system-visual-label">Apresentador digital</span>
            </div>
            <div className="closer-system-copy">
              <span className="section-kicker">Exemplos de roteiro</span>
              <h2 id="closer-system-title">Como a agente responderia?</h2>
              <ConversationExamples />
              <a className="text-link" href="/precos#implantacao">Planejar minha implantação <ArrowIcon /></a>
            </div>
          </RevealOnScroll>
        </section>

        <section className="landing-section governance-section closer-governance-section" id="governanca">
          <RevealOnScroll className="governance-layout closer-governance-layout">
            <div className="governance-copy">
              <span className="section-kicker">Controle da empresa</span>
              <h2>Quem decide o próximo passo?</h2>
              <p>
                O cliente pode parar a qualquer momento. A sua equipe define quando precisa aprovar uma ação
                ou assumir a conversa.
              </p>
              <a className="text-link" href="/precos">Comparar os planos <ArrowIcon /></a>
            </div>
            <div className="closer-governance-list" role="group" aria-label="Princípios de governança do sistema">
              <article><span>01</span><strong>Identificação</strong><p>A agente diz que é uma IA no início.</p></article>
              <article><span>02</span><strong>Contexto</strong><p>A equipe define as fontes e os limites.</p></article>
              <article><span>03</span><strong>Comprovantes</strong><p>A equipe pode conferir ações confirmadas.</p></article>
            </div>
          </RevealOnScroll>
        </section>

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
            <h2>Conheça a sala Axtro</h2>
            {demoEnabled ? (
              <>
                <p>Conheça as etapas do atendimento em uma simulação isolada, com dados fictícios e sem efeitos reais.</p>
                <form action="/demo/start" method="post">
                  <DemoSubmitButton className="btn btn-light btn-large">Abrir demonstração <ArrowIcon /></DemoSubmitButton>
                </form>
                <span className="closing-note">Sem cadastro, cartão ou chamada de vídeo.</span>
              </>
            ) : (
              <>
                <p>Crie sua conta e configure sua agente. As conversas em vídeo dependem da ativação do serviço e do acesso da sua conta.</p>
                <a className="btn btn-light btn-large" href="/signup">Criar minha conta <ArrowIcon /></a>
                <span className="closing-note">Sem cartão para explorar a plataforma. Você escolhe o plano depois.</span>
              </>
            )}
          </RevealOnScroll>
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
