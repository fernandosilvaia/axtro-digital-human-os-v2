import type { MetadataRoute } from "next";

import { HOME_PATH, HREFLANG, LOCALES, PRICING_PATH, PRIVACY_PATH, TERMS_PATH, type Locale } from "@/lib/i18n/region";
import { FILM } from "@/lib/seo";
import { absoluteUrl } from "@/lib/site";

const UPDATED = new Date("2026-12-19T00:00:00.000Z");

// As três versões de cada página se apontam entre si, como no hreflang do HTML.
function languages(paths: Readonly<Record<Locale, string>>) {
  return {
    languages: {
      ...Object.fromEntries(LOCALES.map(locale => [HREFLANG[locale], absoluteUrl(paths[locale])])),
      "x-default": absoluteUrl(paths.pt),
    },
  };
}

const FILM_TITLE: Record<Locale, string> = {
  pt: "Objeção de preço respondida por uma closer de IA em vídeo",
  en: "A price objection answered by an AI video closer",
  es: "Una objeción de precio respondida por una closer de IA en video",
};
const FILM_DESCRIPTION: Record<Locale, string> = {
  pt: "Simulação de 18 segundos gravada com IA e personagens fictícios.",
  en: "An 18-second simulation recorded with AI and fictional characters.",
  es: "Simulación de 18 segundos grabada con IA y personajes ficticios.",
};

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: absoluteUrl("/"),
      lastModified: UPDATED,
      changeFrequency: "weekly",
      priority: 1,
      alternates: languages(HOME_PATH),
      images: [absoluteUrl("/opengraph-image")],
      videos: [film("pt")],
    },
    ...(["en", "es"] as const).map(locale => ({
      url: absoluteUrl(HOME_PATH[locale]),
      lastModified: UPDATED,
      changeFrequency: "weekly" as const,
      priority: 1,
      alternates: languages(HOME_PATH),
      images: [absoluteUrl(HOME_PATH[locale] + "/opengraph-image")],
      videos: [film(locale)],
    })),
    ...LOCALES.map(locale => ({
      url: absoluteUrl(PRICING_PATH[locale]),
      lastModified: UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.8,
      alternates: languages(PRICING_PATH),
    })),
    // Termos em português datam de 31/07/2026. As traduções entraram em 19/12/2026.
    ...LOCALES.map(locale => ({
      url: absoluteUrl(TERMS_PATH[locale]),
      lastModified: locale === "pt" ? new Date("2026-07-31T00:00:00.000Z") : UPDATED,
      changeFrequency: "monthly" as const,
      priority: 0.3,
      alternates: languages(TERMS_PATH),
    })),
    ...LOCALES.map(locale => ({
      url: absoluteUrl(PRIVACY_PATH[locale]),
      lastModified: UPDATED,
      changeFrequency: "monthly" as const,
      priority: 0.3,
      alternates: languages(PRIVACY_PATH),
    })),
  ];
}

function film(locale: Locale) {
  return {
    title: FILM_TITLE[locale],
    description: FILM_DESCRIPTION[locale],
    thumbnail_loc: absoluteUrl(FILM.poster),
    content_loc: absoluteUrl(FILM.video),
    duration: 18,
  };
}
