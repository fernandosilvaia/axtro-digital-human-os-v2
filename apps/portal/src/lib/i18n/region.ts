// Idioma e mercado do site público. O idioma vem da URL. O mercado (moeda e
// tabela de preços) vem do país do visitante. Sem país conhecido, o idioma
// define o mercado. Nada aqui é controle de acesso: é só apresentação.

export const LOCALES = ["pt", "en", "es"] as const;
export type Locale = (typeof LOCALES)[number];
export type Market = "br" | "latam" | "us";

export const LOCALE_COOKIE = "closer_locale";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

export const HOME_PATH: Readonly<Record<Locale, string>> = { pt: "/", en: "/en", es: "/es" };
export const PRICING_PATH: Readonly<Record<Locale, string>> = { pt: "/precos", en: "/en/pricing", es: "/es/precios" };
export const TERMS_PATH: Readonly<Record<Locale, string>> = { pt: "/termos", en: "/en/terms", es: "/es/terminos" };
export const PRIVACY_PATH: Readonly<Record<Locale, string>> = { pt: "/privacidade", en: "/en/privacy", es: "/es/privacidad" };
export const HTML_LANG: Readonly<Record<Locale, string>> = { pt: "pt-BR", en: "en", es: "es-419" };
export const HREFLANG: Readonly<Record<Locale, string>> = { pt: "pt-BR", en: "en", es: "es" };
export const OG_LOCALE: Readonly<Record<Locale, string>> = { pt: "pt_BR", en: "en_US", es: "es_LA" };
export const LOCALE_LABEL: Readonly<Record<Locale, string>> = { pt: "Português", en: "English", es: "Español" };

const PORTUGUESE = new Set(["BR", "PT", "AO", "MZ", "CV", "GW", "ST", "TL"]);
// Porto Rico fala espanhol e compra em dólar na tabela dos Estados Unidos.
const SPANISH_AMERICAS = new Set([
  "AR", "BO", "CL", "CO", "CR", "CU", "DO", "EC", "SV", "GT", "HN", "MX", "NI", "PA", "PY", "PE", "UY", "VE",
]);
const SPANISH_ELSEWHERE = new Set(["ES", "PR", "GQ"]);

export function isLocale(value: unknown): value is Locale {
  return value === "pt" || value === "en" || value === "es";
}

export function normalizeCountry(value: string | null | undefined): string | undefined {
  const code = value?.trim().toUpperCase();
  // XX e T1 são marcadores de borda para país desconhecido e rede anônima.
  return code && /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : undefined;
}

export function localeForCountry(country: string): Locale {
  if (PORTUGUESE.has(country)) return "pt";
  if (SPANISH_AMERICAS.has(country) || SPANISH_ELSEWHERE.has(country)) return "es";
  return "en";
}

export function marketForCountry(country: string): Market {
  if (country === "BR") return "br";
  if (SPANISH_AMERICAS.has(country)) return "latam";
  return "us";
}

export function defaultMarket(locale: Locale): Market {
  return locale === "pt" ? "br" : locale === "es" ? "latam" : "us";
}

export function marketFor(locale: Locale, country: string | undefined): Market {
  return country ? marketForCountry(country) : defaultMarket(locale);
}

// Buscadores e leitores de link recebem sempre a página pedida, na tabela
// padrão do idioma. Assim cada URL indexa um idioma e uma moeda estáveis.
// A lista nomeia só o programa que busca a página. O navegador embutido de um
// aplicativo (LinkedIn, Telegram, Instagram) é uma pessoa, e segue o país dela.
const CRAWLER = /bot\b|crawl|spider|slurp|chatgpt-user|claude-user|claude-web|anthropic-ai|perplexity-user|cohere-ai|googleother|google-inspectiontool|google-site-verification|mediapartners|meta-external|facebookexternalhit|^whatsapp\/|embedly|iframely|bingpreview|link preview|web preview|skypeuripreview|ia_archiver|lighthouse|pagespeed|headless|uptime|pingdom|statuscake|site24x7|gtmetrix|curl\/|wget\/|python-requests|axios\/|node-fetch|go-http-client/i;
export function isCrawler(userAgent: string | null | undefined): boolean {
  // Aparelhos da marca Cubot trazem "bot" no nome sem ser robô.
  return !userAgent || CRAWLER.test(userAgent.replace(/cubot/gi, ""));
}

export function preferredLocale(acceptLanguage: string | null | undefined): Locale | undefined {
  if (!acceptLanguage || acceptLanguage.length > 400) return undefined;
  const ranked = acceptLanguage.split(",").map((part, index) => {
    const [tag = "", ...params] = part.trim().split(";");
    const weight = params.map(param => /^\s*q=([01](?:\.\d{1,3})?)\s*$/.exec(param)?.[1]).find(Boolean);
    return { language: tag.trim().slice(0, 2).toLowerCase(), q: weight === undefined ? 1 : Number(weight), index };
  }).filter(item => item.q > 0).sort((a, b) => b.q - a.q || a.index - b.index);
  return ranked.map(item => item.language).find(isLocale);
}

export interface HomeVisit {
  /** Idioma da URL pedida: "/" é pt, "/en" é en, "/es" é es. */
  readonly page: Locale;
  /** Valor de ?lang=, usado pelo seletor de idioma. */
  readonly requested?: string | null | undefined;
  readonly cookie?: string | null | undefined;
  readonly country?: string | undefined;
  /** Verdadeiro quando o IP é público e não foi encontrado na base. */
  readonly unresolvedPublicAddress?: boolean | undefined;
  readonly acceptLanguage?: string | null | undefined;
  readonly userAgent?: string | null | undefined;
}

export interface HomeDecision {
  /** Idioma de destino quando a resposta é um redirecionamento. */
  readonly redirect?: Locale;
  /** Idioma a gravar no cookie de preferência. */
  readonly remember?: Locale;
}

// Regras, em ordem. 1) Escolha explícita no seletor. 2) Uma URL com idioma é
// sempre respeitada. 3) Na raiz: preferência salva, depois país do IP, depois
// idioma do navegador quando o IP público não está na base.
export function decideHome(visit: HomeVisit): HomeDecision {
  if (isLocale(visit.requested)) {
    return { redirect: visit.requested, remember: visit.requested };
  }
  if (visit.page !== "pt") return {};
  if (isLocale(visit.cookie)) return visit.cookie === "pt" ? {} : { redirect: visit.cookie };
  if (isCrawler(visit.userAgent)) return {};
  const guess = visit.country ? localeForCountry(visit.country)
    : visit.unresolvedPublicAddress ? preferredLocale(visit.acceptLanguage) : undefined;
  return guess && guess !== "pt" ? { redirect: guess } : {};
}

export function pageLocale(pathname: string): Locale | undefined {
  if (pathname === "/") return "pt";
  if (pathname === "/en") return "en";
  if (pathname === "/es") return "es";
  return undefined;
}

/** Rotas públicas em inglês e espanhol. Nunca passam pela sessão do portal. */
export function isLocalizedPublicPath(pathname: string): boolean {
  return pathname === "/en" || pathname === "/es" || pathname === "/en/pricing" || pathname === "/es/precios"
    || pathname === "/en/terms" || pathname === "/es/terminos" || pathname === "/en/privacy" || pathname === "/es/privacidad"
    || pathname === "/en/opengraph-image" || pathname === "/es/opengraph-image";
}

export function formatMoney(value: number, market: Market, locale: Locale): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  const amount = value.toLocaleString(locale === "en" ? "en-US" : locale === "es" ? "es-419" : "pt-BR",
    { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (market === "br") return "R$ " + amount;
  return locale === "en" ? "$" + amount : "US$ " + amount;
}

/** Substitui {chave} por valor em textos de dicionário. */
export function fill(text: string, values: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);
}
