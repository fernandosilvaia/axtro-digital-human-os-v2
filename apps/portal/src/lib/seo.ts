import { CATALOG, startingPrice } from "./lia/offer.ts";
import { defaultMarket, HOME_PATH, PRICING_PATH, type Locale } from "./i18n/region.ts";
import { absoluteUrl } from "./site.ts";

// Dados estruturados compartilhados pelas páginas públicas nos três idiomas.
// Nada aqui declara avaliação, nota, garantia ou resultado: só o que a página mostra.
const CONTEXT = "https://schema.org";
export const ORGANIZATION_ID = `${absoluteUrl("/")}#organization`;

// Filme de 18 segundos da primeira tela. Áudio em português nos três idiomas.
export const FILM = {
  video: "/assets/digital-human/reuniao.mp4",
  poster: "/assets/digital-human/reuniao.webp",
  uploadDate: "2026-12-17T00:00:00-03:00",
  duration: "PT18S",
} as const;

/**
 * Preço de entrada do mercado padrão do idioma: reais em português, dólar
 * regional em espanhol e dólar em inglês. D-V2-254: a página mostra só o
 * "a partir de", então os dados estruturados não declaram a tabela completa.
 */
export function offerSchema(locale: Locale) {
  const market = defaultMarket(locale);
  const { currency } = CATALOG[market];
  const price = startingPrice(market);
  return {
    "@type": "AggregateOffer",
    priceCurrency: currency,
    lowPrice: price,
    url: absoluteUrl(PRICING_PATH[locale]),
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      minPrice: price,
      priceCurrency: currency,
      unitCode: "MON",
    },
  };
}

export function videoSchema(locale: Locale, copy: { readonly name: string; readonly description: string }) {
  return {
    "@context": CONTEXT,
    "@type": "VideoObject",
    "@id": `${absoluteUrl(HOME_PATH[locale])}#film`,
    name: copy.name,
    description: copy.description,
    thumbnailUrl: [absoluteUrl(FILM.poster)],
    uploadDate: FILM.uploadDate,
    duration: FILM.duration,
    contentUrl: absoluteUrl(FILM.video),
    inLanguage: "pt-BR",
    publisher: { "@id": ORGANIZATION_ID },
  };
}

export function breadcrumbSchema(locale: Locale, labels: { readonly home: string; readonly pricing: string }) {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: labels.home, item: absoluteUrl(HOME_PATH[locale]) },
      { "@type": "ListItem", position: 2, name: labels.pricing, item: absoluteUrl(PRICING_PATH[locale]) },
    ],
  };
}

/** Página de preços: o serviço e a lista de planos do mercado padrão do idioma. */
export function pricingSchema(locale: Locale, copy: {
  readonly name: string; readonly description: string;
  readonly home: string; readonly pricing: string;
}) {
  return [
    breadcrumbSchema(locale, { home: copy.home, pricing: copy.pricing }),
    {
      "@context": CONTEXT,
      "@type": "Service",
      "@id": `${absoluteUrl(PRICING_PATH[locale])}#service`,
      name: copy.name,
      description: copy.description,
      serviceType: "AI video sales agent",
      provider: { "@id": ORGANIZATION_ID },
      url: absoluteUrl(PRICING_PATH[locale]),
      offers: offerSchema(locale),
    },
  ];
}

// Onde a Axtro atende e em que idiomas. Usado no nó da organização.
export const ORGANIZATION_REACH = {
  areaServed: ["Brazil", "United States", "Latin America"],
  knowsLanguage: ["pt-BR", "en", "es"],
} as const;
