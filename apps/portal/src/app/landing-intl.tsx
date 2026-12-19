import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import "./public-polish.css";
import "./brasil.css";
import "./studio.css";
import { liaOrigin } from "@/lib/lia/server";
import { RevealOnScroll } from "@/components/reveal-on-scroll";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { isPublicDemoEnabled } from "@/lib/public-demo/server-session";
import { absoluteUrl, createPageMetadata, SITE_NAME } from "@/lib/site";
import { visitorMarket } from "@/lib/i18n/geo";
import { fill, formatMoney, HOME_PATH, HTML_LANG, PRICING_PATH, PRIVACY_PATH, TERMS_PATH, type Locale, type Market } from "@/lib/i18n/region";
import { CATALOG, DEDICATED } from "@/lib/lia/offer";
import { offerSchema, ORGANIZATION_REACH, pricingSchema, videoSchema, type PlanNames } from "@/lib/seo";
import { Brasil } from "./brasil";
import { CloserMark } from "./brand";
import { Roles } from "./cargos";
import { DemoSubmitButton } from "./demo-button";
import { ConversationExamples } from "./exemplos";
import { SalesFlow } from "./fluxo";
import { landing as enLanding, pricing as enOffer, pricingPage as enPricing } from "./i18n/en";
import { landing as esLanding, pricing as esOffer, pricingPage as esPricing } from "./i18n/es";
import { LanguageSwitcher } from "./idioma";
import { DocumentLanguage } from "./idioma-documento";
import type { OgCopy } from "./og-card";
import { MeetingDemo } from "./reuniao";
import { Studio } from "./studio";

// Página inicial e página de preços em inglês e espanhol. A versão em
// português continua em page.tsx e precos/page.tsx, com o texto no próprio arquivo.
export type IntlLocale = Exclude<Locale, "pt">;

export interface LandingCopy {
  meta: {
    title: string; description: string; tagline: string; site: string; software: string; organization: string;
    features: string[]; keywords: string[]; film: { name: string; description: string };
    og: OgCopy;
  };
  nav: {
    home: string; label: string; how: string; roles: string; examples: string; pricing: string; calculator: string;
    faq: string; account: string; signIn: string; book: string;
  };
  hero: { eyebrow: string; quote: string; question: string; lead: string; book: string; plans: string; anchor: [string, string, string]; proof: [string, string] };
  lia: { kicker: string; title: string; objections: string; plan: string; compare: string; alt: string };
  examples: { kicker: string; title: string; lead: string; link: string };
  setup: { kicker: string; title: string; lead: string; steps: [string, string][] };
  faq: { kicker: string; title: string; lead: string; items: { question: string; answer: string; demo?: boolean }[] };
  closing: { mark: string; title: string; lead: string; cta: string; demo: [string, string, string]; account: [string, string, string] };
  footer: { pricing: string; terms: string; privacy: string };
}

export interface PricingPageCopy {
  title: string;
  description: string;
  keywords: string[];
  service: { name: string; description: string };
  crumbs: { home: string; pricing: string };
  nav: string;
  kicker: Record<Market, string>;
  heading: string;
  lead: [string, string, string, string, string];
  contact: [string, string];
}

const LANDING: Record<IntlLocale, LandingCopy> = { en: enLanding, es: esLanding };
const PRICING: Record<IntlLocale, PricingPageCopy> = { en: enPricing, es: esPricing };

const OFFER = { en: enOffer, es: esOffer };
const planNames = (locale: IntlLocale): PlanNames => ({ ...OFFER[locale].names, [DEDICATED]: OFFER[locale].dedicated.name });

export const ogCopy = (locale: IntlLocale) => LANDING[locale].meta.og;
export const ogAlt = (locale: IntlLocale) => {
  const { quote, question, line } = LANDING[locale].meta.og;
  return [SITE_NAME + ".", quote, question, line].join(" ");
};

export function landingMetadata(locale: IntlLocale) {
  const { title, description, keywords } = LANDING[locale].meta;
  return createPageMetadata({
    title, description, keywords, path: HOME_PATH[locale], locale, languages: HOME_PATH,
    image: HOME_PATH[locale] + "/opengraph-image", imageAlt: ogAlt(locale),
  });
}

export function pricingMetadata(locale: IntlLocale) {
  const { title, description, keywords } = PRICING[locale];
  return createPageMetadata({
    title, description, keywords, path: PRICING_PATH[locale], locale, languages: PRICING_PATH,
    image: HOME_PATH[locale] + "/opengraph-image", imageAlt: ogAlt(locale),
  });
}

function structuredData(locale: IntlLocale, t: LandingCopy, faq: LandingCopy["faq"]["items"]) {
  const home = absoluteUrl(HOME_PATH[locale]);
  const organization = `${absoluteUrl("/")}#organization`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": organization,
      name: "Axtro AI",
      url: absoluteUrl("/"),
      logo: absoluteUrl("/icons/icon-512.png"),
      description: t.meta.organization,
      ...ORGANIZATION_REACH,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${home}#website`,
      name: SITE_NAME,
      url: home,
      inLanguage: HTML_LANG[locale],
      publisher: { "@id": organization },
      description: t.meta.site,
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      "@id": `${home}#software`,
      name: SITE_NAME,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: home,
      image: absoluteUrl(HOME_PATH[locale] + "/opengraph-image"),
      inLanguage: HTML_LANG[locale],
      publisher: { "@id": organization },
      description: t.meta.software,
      featureList: t.meta.features,
      offers: offerSchema(locale, planNames(locale)),
    },
    videoSchema(locale, t.meta.film),
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faq.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ];
}

export async function IntlLanding({ locale }: { locale: IntlLocale }) {
  const t = LANDING[locale];
  const request = await headers();
  const origin = liaOrigin();
  const enabled = Boolean(origin && request.get("host") === new URL(origin).host);
  const demoEnabled = isPublicDemoEnabled();
  const market = visitorMarket(locale, request);
  const money = (value: number) => formatMoney(value, market, locale);
  const table = CATALOG[market];
  const setup = money(table.setup);
  const prices = {
    setup, essential: money(table.monthly.Essencial), commercial: money(table.monthly.Comercial),
    team: money(table.monthly.Equipe), dedicated: money(table.dedicated.monthly),
  };
  // Sem demo disponível, a pergunta sobre ela sai da página e dos dados estruturados.
  const faq = t.faq.items.filter(item => demoEnabled || !item.demo)
    .map(item => ({ ...item, answer: fill(item.answer, prices) }));
  return (
    <div className="landing landing--closer closer-public" lang={HTML_LANG[locale]}>
      <DocumentLanguage lang={HTML_LANG[locale]} />
      <ScrollToHash />
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a className="brand-lockup" href="#top" aria-label={t.nav.home}>
            <CloserMark />
            <span>
              <span className="brand-word">Axtro</span>
              <span className="brand-subword">Closer AI Human</span>
            </span>
          </a>
          <nav className="landing-nav-links" aria-label={t.nav.label}>
            <a href="#como-funciona">{t.nav.how}</a>
            <a href="#cargos">{t.nav.roles}</a>
            <a href="#sistema">{t.nav.examples}</a>
            <a href="#implantacao">{t.nav.pricing}</a>
            <a href="#simular">{t.nav.calculator}</a>
            <a href="#faq">{t.nav.faq}</a>
          </nav>
          <LanguageSwitcher current={locale} />
          <nav className="landing-nav-actions" aria-label={t.nav.account}>
            <a className="btn btn-ghost btn-small" href="/login">{t.nav.signIn}</a>
            <a className="btn btn-primary btn-small" href="#agendar">{t.nav.book} <ArrowIcon /></a>
          </nav>
        </div>
      </header>

      <main id="top">
        <section className="hero hero-premium closer-hero" aria-labelledby="closer-hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-pulse" /> {t.hero.eyebrow}</div>
            <h1 id="closer-hero-title" aria-label={t.hero.quote + " " + t.hero.question}
              data-length={t.hero.quote.length > 14 ? "long" : undefined}>
              <span>{t.hero.quote}</span>{" "}
              <em aria-hidden="true">{t.hero.question.split("").map((letter, i) => (
                <span key={i} style={{animationDelay: (180 + i * 42) + "ms"}}>{letter}</span>
              ))}</em>
            </h1>
            <p className="hero-lead">{t.hero.lead}</p>
            <div className="hero-ctas hero-ctas-left">
              <a className="btn btn-primary btn-large" href="#agendar">{t.hero.book} <ArrowIcon /></a>
              <a className="btn btn-ghost btn-large" href="#implantacao">{t.hero.plans}</a>
            </div>
            <p className="br-anchor">
              <a href="#implantacao">{t.hero.anchor[0]}<strong>{fill(t.hero.anchor[1], { from: money(CATALOG[market].monthly.Essencial) })}</strong></a>
              {fill(t.hero.anchor[2], { setup })}
            </p>
            <div className="hero-proof-row">
              <span><CheckIcon /> {t.hero.proof[0]}</span>
              <span><CheckIcon /> {t.hero.proof[1]}</span>
            </div>
          </div>
          <MeetingDemo locale={locale} />
        </section>

        <section className="landing-section lia-live" aria-labelledby="live-heading">
          <div className="lia-invite">
            <span className="section-kicker">{t.lia.kicker}</span>
            <h2 id="live-heading">{t.lia.title}</h2>
            <p>{t.lia.objections}</p>
            <p>{t.lia.plan}</p>
            <a className="text-link" href="#implantacao">{t.lia.compare} <ArrowIcon /></a>
          </div>
          <Studio enabled={enabled} locale={locale}>
            <Image src="/assets/digital-human/lia.webp" alt={t.lia.alt}
              width={720} height={480} sizes="(max-width: 980px) 100vw, 660px" />
          </Studio>
        </section>

        <SalesFlow locale={locale} />

        <Roles locale={locale} />

        <section className="landing-section studio-test" id="sistema" aria-labelledby="closer-system-title">
          <RevealOnScroll className="studio-examples">
            <div className="closer-section-heading">
              <span className="section-kicker">{t.examples.kicker}</span>
              <h2 id="closer-system-title">{t.examples.title}</h2>
              <p>{t.examples.lead}</p>
              <a className="text-link" href={PRICING_PATH[locale] + "#implantacao"}>{t.examples.link} <ArrowIcon /></a>
            </div>
            <div className="studio-scripts">
              <ConversationExamples locale={locale} />
            </div>
          </RevealOnScroll>
        </section>

        <section className="landing-section studio-controls" id="governanca" aria-labelledby="controls-title">
          <RevealOnScroll className="studio-brief">
            <div>
              <span className="section-kicker">{t.setup.kicker}</span>
              <h2 id="controls-title">{t.setup.title}</h2>
              <p>{t.setup.lead}</p>
            </div>
            <ol>
              {t.setup.steps.map(([title, text], index) => (
                <li key={title}><b>0{index + 1}</b><span><strong>{title}</strong> {text}</span></li>
              ))}
            </ol>
          </RevealOnScroll>
        </section>

        <Brasil locale={locale} market={market} />

        <section className="landing-section faq-section closer-faq-section" id="faq" aria-labelledby="faq-title">
          <RevealOnScroll className="section-heading split-heading closer-section-heading">
            <div>
              <span className="section-kicker">{t.faq.kicker}</span>
              <h2 id="faq-title">{t.faq.title}</h2>
            </div>
            <p>{t.faq.lead}</p>
          </RevealOnScroll>
          <RevealOnScroll className="faq-list">
            {faq.map((item) => (
              <details className="faq-item" key={item.question}>
                <summary>{item.question}<span aria-hidden="true">+</span></summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </RevealOnScroll>
        </section>

        <section className="landing-section closing-section closer-closing-section">
          <RevealOnScroll className="closing-panel closer-closing-panel">
            <div className="closing-panel-mark"><span className="eyebrow-pulse" /> {t.closing.mark}</div>
            <h2>{t.closing.title}</h2>
            <p>{t.closing.lead}</p>
            <a className="btn btn-primary btn-large" href="#implantacao">{t.closing.cta} <ArrowIcon /></a>
          </RevealOnScroll>
          <div className="studio-alternate">
            {demoEnabled ? (
              <>
                <p>{t.closing.demo[0]}</p>
                <form action="/demo/start" method="post">
                  <DemoSubmitButton className="btn btn-primary btn-large">{t.closing.demo[1]} <ArrowIcon /></DemoSubmitButton>
                </form>
                <span className="closing-note">{t.closing.demo[2]}</span>
              </>
            ) : (
              <>
                <p>{t.closing.account[0]}</p>
                <a className="btn btn-light btn-large" href="/signup">{t.closing.account[1]} <ArrowIcon /></a>
                <span className="closing-note">{t.closing.account[2]}</span>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="brand-lockup"><CloserMark /><span><span className="brand-word">Axtro</span><span className="brand-subword">Closer AI Human</span></span></div>
        <span>© 2026 Axtro AI</span>
        <a href={PRICING_PATH[locale]}>{t.footer.pricing}</a>
        <a href={TERMS_PATH[locale]}>{t.footer.terms}</a>
        <a href={PRIVACY_PATH[locale]}>{t.footer.privacy}</a>
        <a href="mailto:fernando@axtroai.com">fernando@axtroai.com</a>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData(locale, t, faq)) }} />
    </div>
  );
}

export async function IntlPricing({ locale }: { locale: IntlLocale }) {
  const t = PRICING[locale];
  const nav = LANDING[locale].nav;
  const market = visitorMarket(locale, await headers());
  const schema = pricingSchema(locale, { ...t.service, names: planNames(locale), ...t.crumbs });
  return (
    <main className="closer-public pricing-page" lang={HTML_LANG[locale]}>
      <DocumentLanguage lang={HTML_LANG[locale]} />
      <ScrollToHash />
      <nav className="pricing-nav" aria-label={t.nav}>
        <Link href={HOME_PATH[locale]} className="brand-lockup" aria-label={nav.home}>
          <CloserMark />
          <span>
            <span className="brand-word">Axtro</span>
            <span className="brand-subword">Closer AI Human</span>
          </span>
        </Link>
        <LanguageSwitcher current={locale} paths={PRICING_PATH} remember={false} />
        <Link href="/login" className="btn btn-ghost">{nav.signIn}</Link>
      </nav>
      <header className="pricing-header">
        <span className="section-kicker">{t.kicker[market]}</span>
        <h1 id="pricing-title">{t.heading}</h1>
        <p>{t.lead[0]}<a href="#simular">{t.lead[1]}</a>{t.lead[2]}<a href="#agendar">{t.lead[3]}</a>{t.lead[4]}</p>
      </header>
      <Brasil pricing locale={locale} market={market} />
      <footer className="pricing-contact">
        <span>{t.contact[0]}</span>
        <a href="mailto:fernando@axtroai.com?subject=Axtro%20Closer">{t.contact[1]}</a>
      </footer>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
    </main>
  );
}

function ArrowIcon() {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h9M8.5 3.5 13 8l-4.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function CheckIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="m3 7 2.3 2.3L11 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
