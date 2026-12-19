import { existsSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { Reader } from "mmdb-lib";
import { defaultMarket, isCrawler, marketFor, normalizeCountry, type Locale, type Market } from "./region.ts";

// País do visitante para escolher idioma e moeda. Usa uma base local de país
// por IP (CC0, sem chamada externa e sem guardar o resultado). O IP nunca sai
// do processo. Falha sempre para "desconhecido".
//
// Um cabeçalho de país só é confiável quando um CDN na frente o sobrescreve.
// Sem CDN, o visitante poderia enviá-lo e escolher a tabela de preços. Por
// isso ele só vale quando CLOSER_GEO_COUNTRY_HEADER nomeia o cabeçalho da borda.
const EDGE_COUNTRY_HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code"];
const DATABASE = "node_modules/@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb";

type Lookup = (address: string) => string | undefined;
let lookup: Lookup | null | undefined;

function openDatabase(): Lookup | null {
  for (const base of [process.cwd(), join(process.cwd(), "apps", "portal")]) {
    const file = join(base, DATABASE);
    if (!existsSync(file)) continue;
    const reader = new Reader(readFileSync(file));
    // A base traz só o código do país, um formato que os tipos da biblioteca não descrevem.
    return address => normalizeCountry((reader.get(address) as { country_code?: string } | null)?.country_code);
  }
  return null;
}

// Um IPv4 pode chegar embrulhado em IPv6 ("::ffff:8.8.8.8"). A base só o
// reconhece na forma simples.
function plainAddress(address: string): string {
  const lower = address.trim().toLowerCase();
  return lower.startsWith("::ffff:") && isIP(lower.slice(7)) === 4 ? lower.slice(7) : lower;
}

export function countryForAddress(address: string): string | undefined {
  const plain = plainAddress(address);
  if (!isPublicAddress(plain)) return undefined;
  if (lookup === undefined) {
    // Uma base ilegível fica marcada como ausente, sem nova leitura a cada visita.
    try { lookup = openDatabase(); } catch { lookup = null; }
    if (!lookup) console.warn("geo.database_missing");
  }
  try {
    return lookup?.(plain);
  } catch {
    return undefined;
  }
}

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0));
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPublicAddress(lower.slice(7));
    return !(lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("2001:db8"));
  }
  return false;
}

// A borda confiável acrescenta o IP da conexão no fim de X-Forwarded-For. O
// endereço público mais à direita é o que o visitante não escolhe.
export function clientAddress(forwardedFor: string | null, realIp: string | null): string | undefined {
  const hops = (forwardedFor ?? "").split(",").map(plainAddress).filter(Boolean).reverse();
  return [...hops, plainAddress(realIp ?? "")].find(isPublicAddress);
}

export interface VisitorOrigin {
  readonly country?: string | undefined;
  readonly unresolvedPublicAddress: boolean;
}

export function visitorOrigin(headers: { get(name: string): string | null },
  edgeHeader = process.env.CLOSER_GEO_COUNTRY_HEADER): VisitorOrigin {
  const trusted = edgeHeader?.trim().toLowerCase();
  if (trusted && EDGE_COUNTRY_HEADERS.includes(trusted)) {
    const country = normalizeCountry(headers.get(trusted));
    if (country) return { country, unresolvedPublicAddress: false };
  }
  const address = clientAddress(headers.get("x-forwarded-for"), headers.get("x-real-ip"));
  if (!address) return { unresolvedPublicAddress: false };
  const country = countryForAddress(address);
  return { country, unresolvedPublicAddress: !country };
}

/**
 * Tabela de preços que a página mostra. Pessoas veem a tabela do próprio país.
 * Buscadores e robôs de IA leem sempre a tabela padrão do idioma, para que
 * cada URL seja indexada com uma moeda estável, seja qual for a origem do robô.
 */
export function visitorMarket(locale: Locale, headers: Headers): Market {
  if (isCrawler(headers.get("user-agent"))) return defaultMarket(locale);
  return marketFor(locale, visitorOrigin(headers).country);
}
