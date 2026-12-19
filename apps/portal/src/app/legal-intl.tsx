import type { ReactNode } from "react";

import { HOME_PATH, HREFLANG, HTML_LANG, LOCALES, PRIVACY_PATH, TERMS_PATH, type Locale } from "@/lib/i18n/region";
import { createPageMetadata, SITE_NAME } from "@/lib/site";
import { contact } from "./contato/contract";
import { legal as en } from "./i18n/en";
import { legal as es } from "./i18n/es";
import { DocumentLanguage } from "./idioma-documento";

// Termos e Aviso de Privacidade em inglês e espanhol. O texto de referência é
// o português, em termos/page.tsx e privacidade/page.tsx: cada seção daqui
// traduz a seção de mesma posição de lá, sem acrescentar compromisso.
export type LegalKind = "terms" | "privacy";
export interface LegalDocument {
  title: string;
  description: string;
  version: string;
  /** O corpo aceita {site}, {contact}, {mail} e {privacy}. */
  sections: readonly { heading: string; body: string }[];
}
export interface LegalCopy {
  back: string;
  reference: string;
  original: string;
  privacyLink: string;
  terms: LegalDocument;
  privacy: LegalDocument;
}

type IntlLocale = Exclude<Locale, "pt">;
const COPY: Record<IntlLocale, LegalCopy> = { en, es };
const PATHS: Record<LegalKind, Readonly<Record<Locale, string>>> = { terms: TERMS_PATH, privacy: PRIVACY_PATH };
const LANGUAGE_NAME: Record<Locale, string> = { pt: "Português", en: "English", es: "Español" };
const LINK = { color: "var(--accent)", textDecoration: "underline" };

export function legalMetadata(locale: IntlLocale, kind: LegalKind) {
  const page = COPY[locale][kind];
  return createPageMetadata({
    title: `${page.title}, ${SITE_NAME}`,
    description: page.description.replaceAll("{site}", SITE_NAME),
    path: PATHS[kind][locale],
    locale,
    languages: PATHS[kind],
  });
}

// As três versões de cada documento, com a atual sem link.
export function LegalLanguages({ kind, current }: { kind: LegalKind; current: Locale }) {
  return (
    <p style={{ fontSize: "0.85rem", marginBottom: 24 }}>
      {LOCALES.map((locale, index) => (
        <span key={locale}>
          {index > 0 && " · "}
          {locale === current
            ? <strong lang={HTML_LANG[locale]}>{LANGUAGE_NAME[locale]}</strong>
            : <a href={PATHS[kind][locale]} hrefLang={HREFLANG[locale]} lang={HTML_LANG[locale]} style={LINK}>{LANGUAGE_NAME[locale]}</a>}
        </span>
      ))}
    </p>
  );
}

export function LegalPage({ locale, kind }: { locale: IntlLocale; kind: LegalKind }) {
  const t = COPY[locale];
  const page = t[kind];
  const slots: Record<string, ReactNode> = {
    "{site}": SITE_NAME,
    "{contact}": contact,
    "{mail}": <a href={"mailto:" + contact}>{contact}</a>,
    "{privacy}": <a href={PRIVACY_PATH[locale]} style={LINK}>{t.privacyLink}</a>,
  };
  const rich = (text: string) => text.split(/(\{[a-z]+\})/).map((part, index) =>
    <span key={index}>{part in slots ? slots[part] : part}</span>);
  return (
    <main lang={HTML_LANG[locale]} style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px", lineHeight: 1.65 }}>
      <DocumentLanguage lang={HTML_LANG[locale]} />
      <h1 style={{ fontSize: "1.5rem", marginBottom: 8 }}>{page.title}</h1>
      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 8 }}>{page.version}</p>
      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: 8 }}>
        {t.reference}{" "}
        <a href={PATHS[kind].pt} hrefLang={HREFLANG.pt} style={LINK}>{t.original}</a>
      </p>
      <LegalLanguages kind={kind} current={locale} />
      <section style={{ display: "grid", gap: 16, fontSize: "0.95rem" }}>
        {page.sections.map(section => (
          <p key={section.heading}><strong>{section.heading}</strong> {rich(section.body)}</p>
        ))}
      </section>
      <p style={{ marginTop: 32, fontSize: "0.85rem" }}>
        <a href={HOME_PATH[locale]} style={{ color: "var(--accent)" }}>← {t.back}</a>
      </p>
    </main>
  );
}
