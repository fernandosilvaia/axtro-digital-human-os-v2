import { headers } from "next/headers";
import Image from "next/image";
import "./public-polish.css";
import "./brasil.css";
import "./studio.css";
import { liaOrigin } from "@/lib/lia/server";
import { Studio } from "./studio";
import { SalesFlow } from "./fluxo";
import { Brasil } from "./brasil";
import { MeetingDemo } from "./reuniao";
import { CloserMark } from "./brand";
import { Roles } from "./cargos";
import { LanguageSwitcher } from "./idioma";

import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { DemoSubmitButton } from "./demo-button";
import { ConversationExamples } from "./exemplos";
import { isPublicDemoEnabled } from "@/lib/public-demo/server-session";
import { absoluteUrl, createPageMetadata, SITE_NAME } from "@/lib/site";
import { visitorMarket } from "@/lib/i18n/geo";
import { formatMoney, HOME_PATH, type Market } from "@/lib/i18n/region";
import { CATALOG, DEDICATED } from "@/lib/lia/offer";
import { offerSchema, ORGANIZATION_REACH, videoSchema, type PlanNames } from "@/lib/seo";

// Os convites para a demo dependem de configuração de runtime (segredo e trava
// de borda). Renderizar por requisição evita que o build congele esse estado.
export const dynamic = "force-dynamic";

export const metadata = createPageMetadata({
  title: "Closer de IA em vídeo para vendas | Axtro Closer AI Human",
  description:
    "“Achei caro.” E agora? A agente de IA conversa em vídeo com seu cliente, responde a objeção e pede a decisão. Piloto desde R$ 397/mês + implantação de R$ 990.",
  path: "/",
  languages: HOME_PATH,
  keywords: [
    "closer de IA", "closer de IA em vídeo", "vendedor de IA", "SDR de IA", "agente de IA em vídeo",
    "avatar de IA para vendas", "funcionária de IA", "atendente virtual em vídeo", "IA para fechamento de vendas",
    "humano digital para empresas", "onboarding com IA", "sucesso do cliente com IA",
  ],
});

const PLAN_NAMES: PlanNames = { Essencial: "Essencial", Comercial: "Comercial", Equipe: "Equipe", [DEDICATED]: DEDICATED };
const PRICE_FAQ_QUESTION = "Quanto custa um closer de IA em vídeo?";

// Resposta de preço da tabela que o visitante vê. Buscadores leem a do Brasil.
function priceAnswer(market: Market) {
  const table = CATALOG[market];
  const money = (value: number) => formatMoney(value, market, "pt");
  return `${market === "br" ? "No Brasil, o" : "O"} piloto custa a partir de ${money(table.monthly.Essencial)} por mês, com implantação única de ${money(table.setup)}. O plano Comercial custa ${money(table.monthly.Comercial)} e o Equipe custa ${money(table.monthly.Equipe)} por mês. A Operação dedicada, com avatar e voz próprios, custa ${money(table.dedicated.monthly)} por mês. São valores de referência para proposta, sem impostos.`;
}

const DEMO_FAQ_QUESTION = "Como funciona a demonstração?";
const SETUP_FAQ_QUESTION = "O que a Axtro faz na implantação?";

const FAQ_ITEMS = [
  {
    question: "O que é o Axtro Closer AI Human?",
    answer:
      "É uma plataforma para criar agentes de IA que apresentam produtos e respondem a dúvidas em vídeo. Cada empresa escolhe as fontes de informação e define os limites da conversa.",
  },
  {
    question: "O que é um closer de IA em vídeo?",
    answer:
      "É uma agente de inteligência artificial com rosto e voz que conversa por vídeo com o cliente, responde objeções com o conteúdo aprovado pela empresa e pede a decisão. Ela se identifica como IA desde o início e passa a conversa para um vendedor quando o roteiro exige.",
  },
  {
    question: PRICE_FAQ_QUESTION,
    answer: priceAnswer("br"),
  },
  {
    question: "Qual a diferença entre um closer de IA em vídeo e um chatbot?",
    answer:
      "O chatbot responde por texto. O closer de IA em vídeo conversa por voz e vídeo em tempo real, segue o roteiro de venda aprovado pela empresa, trabalha a objeção e pede a decisão. No Closer, o cliente sempre sabe que fala com uma IA.",
  },
  {
    question: "Estou falando ao vivo com a Lia?",
    answer:
      "Quando o botão “Conversar com a Lia” estiver disponível, clique e fale no seu idioma. Pode mudar de idioma durante a conversa. A Lia acompanha sem precisar reiniciar. A conversa dura até dois minutos. A Lia usa seu microfone, sem câmera. O vídeo de 18 segundos no início da página é uma cena fictícia gravada com IA.",
  },
  {
    question: "O closer de IA fecha vendas sozinho?",
    answer:
      "A Lia entende o volume e a duração das conversas, recomenda o menor plano que atende à sua operação e pergunta se você quer avançar. Você pode pedir uma proposta diretamente ou conversar com um especialista. A contratação depende da sua aprovação.",
  },
  {
    question: "Como a empresa mantém o controle da conversa?",
    answer:
      "A equipe escolhe os materiais, as permissões e as ações que exigem aprovação. Depois da conversa, pode conferir o que foi registrado com o consentimento do cliente.",
  },
  {
    question: SETUP_FAQ_QUESTION,
    answer:
      "Preparamos o roteiro com sua equipe, organizamos as respostas aprovadas e ensaiamos quando um vendedor deve assumir. No piloto Brasil, a implantação de um produto custa R$ 990 uma única vez, além da mensalidade do plano escolhido.",
  },
  {
    question: "Que outros cargos a agente pode assumir?",
    answer:
      "Closer e SDR de entrada estão prontos para piloto. Onboarding, sucesso do cliente, suporte de primeiro nível, agendamento, triagem de candidatos e treinamento de vendas usam o mesmo sistema e entram sob projeto. Em setores regulados, um profissional habilitado conclui o atendimento.",
  },
  {
    question: "Em quais idiomas funciona?",
    answer:
      "O site e a equipe comercial atendem em português, inglês e espanhol. A Lia acompanha o idioma que você falar durante a conversa. Os idiomas da sua própria agente são definidos na proposta.",
  },
  {
    question: "Por que os preços mudam conforme o país?",
    answer:
      "Os preços seguem o mercado da empresa contratante: reais no Brasil e dólares nos demais países, com uma tabela própria para a América Latina. As franquias dos planos são as mesmas em todos os mercados.",
  },
  {
    question: "Posso integrar o Closer ao meu CRM?",
    answer:
      "Avaliamos o sistema que você usa, quais dados podem ser enviados e quais ações precisam de aprovação. A proposta detalha o que é viável e quanto custa a integração.",
  },
  {
    question: "Como funciona a ativação do vídeo?",
    answer:
      "A disponibilidade de vídeo depende da ativação da conta. A demonstração ao vivo da Lia depende de vagas disponíveis. A equipe da Axtro valida a configuração de vídeo para cada projeto.",
  },
  {
    question: DEMO_FAQ_QUESTION,
    answer:
      "Você explora uma simulação isolada com dados fictícios, sem abrir conta, pagar ou iniciar uma chamada de vídeo. O progresso fica temporariamente neste navegador.",
  },
] as const;

function structuredData(faqItems: readonly { question: string; answer: string }[]) {
  return [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${absoluteUrl("/")}#organization`,
    name: "Axtro AI",
    url: absoluteUrl("/"),
    logo: absoluteUrl("/icons/icon-512.png"),
    description: "Empresa responsável pelo Axtro Closer AI Human e pelo Axtro Digital Human OS.",
    ...ORGANIZATION_REACH,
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
    offers: offerSchema("pt", PLAN_NAMES),
  },
  videoSchema("pt", {
    name: "Objeção de preço respondida por uma closer de IA em vídeo",
    description: "Simulação de 18 segundos gravada com IA e personagens fictícios. O cliente diz que achou caro, e a agente Lia faz a pergunta que o leva a pedir a proposta.",
  }),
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

export default async function LandingPage() {
  const request = await headers();
  const origin = liaOrigin();
  const enabled = Boolean(origin && request.get("host") === new URL(origin).host);
  const demoEnabled = isPublicDemoEnabled();
  // Quem lê em português fora do Brasil vê a tabela do próprio país.
  const market = visitorMarket("pt", request);
  const money = (value: number) => formatMoney(value, market, "pt");
  // Sem demo disponível, a pergunta sobre ela sai da página e dos dados estruturados.
  const faqItems = FAQ_ITEMS.filter((item) => demoEnabled || item.question !== DEMO_FAQ_QUESTION)
    .map((item) => market !== "br" && item.question === SETUP_FAQ_QUESTION
      ? { ...item, answer: `Preparamos o roteiro com sua equipe, organizamos as respostas aprovadas e ensaiamos quando um vendedor deve assumir. No piloto, a implantação de um produto custa ${money(CATALOG[market].setup)} uma única vez, além da mensalidade do plano escolhido.` }
      : market !== "br" && item.question === PRICE_FAQ_QUESTION ? { ...item, answer: priceAnswer(market) }
      : item);
  return (
    <div className="landing landing--closer closer-public">
      <ScrollToHash />
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a className="brand-lockup" href="#top" aria-label="Axtro Closer AI Human, início">
            <CloserMark />
            <span>
              <span className="brand-word">Axtro</span>
              <span className="brand-subword">Closer AI Human</span>
            </span>
          </a>
          <nav className="landing-nav-links" aria-label="Navegação da página inicial">
            <a href="#como-funciona">Como funciona</a>
            <a href="#cargos">Cargos</a>
            <a href="#sistema">Exemplos</a>
            <a href="#implantacao">Preços</a>
            <a href="#simular">Simular</a>
            <a href="#faq">FAQ</a>
          </nav>
          <LanguageSwitcher current="pt" />
          <nav className="landing-nav-actions" aria-label="Ações de conta">
            <a className="btn btn-ghost btn-small" href="/login">Entrar</a>
            <a className="btn btn-primary btn-small" href="#agendar">Agendar <ArrowIcon /></a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero hero-premium closer-hero" aria-labelledby="closer-hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-pulse" /> Closer de IA em vídeo</div>
            <h1 id="closer-hero-title" aria-label="“Achei caro.” E agora?">
              <span>“Achei caro.”</span>{" "}
              <em aria-hidden="true">{"E agora?".split("").map((letter, i) => (
                <span key={i} style={{animationDelay: (180 + i * 42) + "ms"}}>{letter}</span>
              ))}</em>
            </h1>
            <p className="hero-lead">
              O cliente achou outra oferta mais barata. Em 18 segundos, veja a pergunta que a Lia faz para ele pedir a proposta.
            </p>
            <div className="hero-ctas hero-ctas-left">
              <a className="btn btn-primary btn-large" href="#agendar">Agendar com especialista <ArrowIcon /></a>
              <a className="btn btn-ghost btn-large" href="#implantacao">Ver planos</a>
            </div>
            {market === "br"
              ? <p className="br-anchor"><a href="#implantacao">Piloto Brasil a partir de <strong>R$ 397/mês</strong></a> + R$ 990 de implantação única.</p>
              : <p className="br-anchor"><a href="#implantacao">Piloto a partir de <strong>{money(CATALOG[market].monthly.Essencial)}/mês</strong></a> + {money(CATALOG[market].setup)} de implantação única.</p>}
            <div className="hero-proof-row">
              <span><CheckIcon /> IA sempre identificada</span>
              <span><CheckIcon /> Proposta sem reunião</span>
            </div>
          </div>
          <MeetingDemo />
        </section>

        <section className="landing-section lia-live" aria-labelledby="live-heading">
          <div className="lia-invite">
            <span className="section-kicker">Lia · Inteligência artificial</span>
            <h2 id="live-heading">Agora, a objeção é sua.</h2>
            <p>“Preciso falar com meu sócio.” “Já tenho uma equipe comercial.” Traga a dúvida que mais ouve nas suas vendas e veja como a Lia responde.</p>
            <p>Para escolher um plano, conte quantas conversas você espera por mês e quanto tempo dura cada uma.</p>
            <a className="text-link" href="#implantacao">Comparar planos <ArrowIcon /></a>
          </div>
          <Studio enabled={enabled}>
            <Image src="/assets/digital-human/lia.webp" alt="Lia, closer de IA da Axtro"
              width={720} height={480} sizes="(max-width: 980px) 100vw, 660px" />
          </Studio>
        </section>

        <SalesFlow />

        <Roles />

        <section className="landing-section studio-test" id="sistema" aria-labelledby="closer-system-title">
          <RevealOnScroll className="studio-examples">
            <div className="closer-section-heading">
              <span className="section-kicker">Exemplos por setor</span>
              <h2 id="closer-system-title">E se fosse o seu cliente?</h2>
              <p>Escolha um setor. Veja o que a agente pode explicar e quando precisa trazer um especialista para a conversa.</p>
              <a className="text-link" href="/precos#implantacao">Ver planos para a minha empresa <ArrowIcon /></a>
            </div>
            <div className="studio-scripts">
              <ConversationExamples />
            </div>
          </RevealOnScroll>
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

        <Brasil market={market} />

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
            <p>Escolha o volume de conversas e peça uma proposta para colocar a Lia na sua operação.</p>
            <a className="btn btn-primary btn-large" href="#implantacao">Escolher meu plano <ArrowIcon /></a>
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
                <p>Prefere conhecer a plataforma por conta própria? Criar a conta é gratuito. Os planos são contratados por proposta, com a equipe, e o vídeo depende de ativação.</p>
                <a className="btn btn-light btn-large" href="/signup">Criar minha conta <ArrowIcon /></a>
                <span className="closing-note">Sem cartão para explorar a plataforma. O site não faz cobrança automática.</span>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="brand-lockup"><CloserMark /><span><span className="brand-word">Axtro</span><span className="brand-subword">Closer AI Human</span></span></div>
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

function CheckIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="m3 7 2.3 2.3L11 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
