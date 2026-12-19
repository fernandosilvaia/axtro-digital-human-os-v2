import type { Metadata } from "next";

import { HREFLANG, LOCALES, OG_LOCALE, type Locale } from "./i18n/region.ts";

/**
 * The public marketing surface has one reviewed canonical origin. Runtime
 * callback origins are validated separately in `public-origin.ts`; a preview
 * deployment must never become the URL that search engines or AI answers use.
 */
export const SITE_URL = "https://closer.axtroai.com";
export const SITE_NAME = "Axtro Closer AI Human";
export const SITE_TAGLINE = "Closer de IA em vídeo";
export const SITE_DESCRIPTION =
  "Closer de IA em vídeo para conversas comerciais com presença identificada, contexto autorizado e controle da sua equipe.";
export const OG_IMAGE_PATH = "/opengraph-image";

export function absoluteUrl(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new TypeError("Public site paths must be root-relative");
  }

  return new URL(path, `${SITE_URL}/`).toString();
}

export function createPageMetadata({
  title,
  description,
  path,
  noIndex = false,
  locale = "pt",
  languages,
  image = OG_IMAGE_PATH,
  imageAlt = `${SITE_NAME}, ${SITE_TAGLINE} com presença identificada e operação sob controle`,
  keywords,
}: {
  readonly title: string;
  readonly description: string;
  readonly path: string;
  readonly noIndex?: boolean;
  /** Idioma da página. Define o locale do Open Graph. */
  readonly locale?: Locale;
  /** Caminho da mesma página em cada idioma. Gera hreflang e x-default. */
  readonly languages?: Readonly<Record<Locale, string>>;
  readonly image?: string;
  readonly imageAlt?: string;
  /** Termos de busca da página. O Google ignora, outros buscadores e leitores usam. */
  readonly keywords?: readonly string[];
}): Metadata {
  return {
    title,
    description,
    ...(keywords?.length ? { keywords: [...keywords] } : {}),
    applicationName: SITE_NAME,
    authors: [{ name: "Axtro AI", url: SITE_URL }],
    creator: "Axtro AI",
    publisher: "Axtro AI",
    category: "technology",
    alternates: {
      canonical: path,
      ...(languages ? {
        languages: {
          ...Object.fromEntries(LOCALES.map(item => [HREFLANG[item], languages[item]])),
          // A raiz escolhe o idioma pelo país do visitante.
          "x-default": languages.pt,
        },
      } : {}),
    },
    // Páginas públicas liberam trecho, imagem grande e prévia de vídeo nos resultados.
    robots: noIndex ? { index: false, follow: false } : {
      index: true, follow: true,
      googleBot: { index: true, follow: true, "max-snippet": -1, "max-image-preview": "large", "max-video-preview": -1 },
    },
    openGraph: {
      title,
      description,
      url: absoluteUrl(path),
      type: "website",
      locale: OG_LOCALE[locale],
      ...(languages ? { alternateLocale: LOCALES.filter(item => item !== locale).map(item => OG_LOCALE[item]) } : {}),
      siteName: SITE_NAME,
      images: [{
        url: absoluteUrl(image),
        width: 1200,
        height: 630,
        alt: imageAlt,
      }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [absoluteUrl(image)],
    },
  };
}
