import type { Market } from "../i18n/region.ts";

// Solicitação comercial. Não representa limite, reserva ou preço do Stripe.
export const SETUP = 990;
export const OFFERS = [
  { name: "Essencial", monthly: 397, calls: 15, minutes: 5, purpose: "Primeiras conversas" },
  { name: "Comercial", monthly: 897, calls: 35, minutes: 7, purpose: "Demonstrações semanais" },
  { name: "Equipe", monthly: 1597, calls: 70, minutes: 7, purpose: "Atendimento frequente" },
] as const;

// Catálogo por preço crescente. Cada conversa precisa caber inteira na franquia.
export function recommendOffer(calls: number, minutes: number) {
  if (!Number.isInteger(calls) || calls < 1 || !Number.isFinite(minutes) || minutes <= 0) return;
  return OFFERS.find(item => item.calls >= calls && item.minutes >= minutes);
}

export type OfferName = (typeof OFFERS)[number]["name"];
export const DEDICATED = "Operação dedicada";
export const CUSTOM = "Sob medida";

// Tabela por mercado. As franquias são as mesmas em todos os mercados. Muda a
// moeda e o valor. O Brasil paga em reais com preço próprio, não o dólar
// convertido. Os demais mercados pagam em dólar. Valores de referência para
// proposta, sem cobrança automática.
export interface RegionalCatalog {
  readonly currency: "BRL" | "USD";
  readonly setup: number;
  readonly monthly: Readonly<Record<OfferName, number>>;
  /** Plano acima da escada do piloto. Fica fora de recommendOffer. */
  readonly dedicated: {
    readonly monthly: number;
    readonly setup: number;
    readonly minutes: number;
    readonly meetingMinutes: number;
    readonly extraMinute: number;
  };
}

export const CATALOG: Readonly<Record<Market, RegionalCatalog>> = {
  br: {
    currency: "BRL", setup: SETUP,
    monthly: { Essencial: OFFERS[0].monthly, Comercial: OFFERS[1].monthly, Equipe: OFFERS[2].monthly },
    dedicated: { monthly: 5000, setup: 5000, minutes: 1800, meetingMinutes: 15, extraMinute: 2.5 },
  },
  latam: {
    currency: "USD", setup: 199,
    monthly: { Essencial: 79, Comercial: 179, Equipe: 319 },
    dedicated: { monthly: 997, setup: 997, minutes: 1800, meetingMinutes: 15, extraMinute: 0.5 },
  },
  us: {
    currency: "USD", setup: 990,
    monthly: { Essencial: 197, Comercial: 447, Equipe: 797 },
    dedicated: { monthly: 2497, setup: 2500, minutes: 1800, meetingMinutes: 15, extraMinute: 1.25 },
  },
};

/**
 * Preço de entrada mostrado no site e dito pela Lia: a mensalidade do menor
 * plano do mercado. D-V2-254: a tabela completa só aparece na proposta.
 */
export function startingPrice(market: Market): number {
  return CATALOG[market].monthly.Essencial;
}

// Premissas de custo para a trava de margem. Vídeo US$ 0,12 por minuto
// adicional, mais US$ 0,05 de voz, modelo e sala, mais 10% de reconexões.
// O câmbio de referência é conservador de propósito: o real mais fraco do que
// o praticado reduz a margem calculada do Brasil.
export const COST_PER_MINUTE_USD = 0.187;
export const REFERENCE_BRL_PER_USD = 6;
export const MINIMUM_VARIABLE_MARGIN = 0.55;

const usd = (market: Market, value: number) =>
  CATALOG[market].currency === "BRL" ? value / REFERENCE_BRL_PER_USD : value;

/** Margem variável com a franquia inteira usada. Não inclui tributos, taxa de pagamento, suporte nem comissão. */
export function variableMargin(market: Market, plan: OfferName | typeof DEDICATED) {
  if (plan === DEDICATED) {
    const { monthly, minutes } = CATALOG[market].dedicated;
    return 1 - (minutes * COST_PER_MINUTE_USD) / usd(market, monthly);
  }
  const offer = OFFERS.find(item => item.name === plan)!;
  return 1 - (offer.calls * offer.minutes * COST_PER_MINUTE_USD) / usd(market, CATALOG[market].monthly[plan]);
}

export function extraMinuteMargin(market: Market) {
  return 1 - COST_PER_MINUTE_USD / usd(market, CATALOG[market].dedicated.extraMinute);
}
