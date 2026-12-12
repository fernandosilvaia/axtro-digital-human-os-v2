/**
 * Quarto adapter de provider real do projeto: Stripe, cobrança dos planos
 * do Digital Human OS (D-V2-101). Mesma disciplina dos outros três
 * (OpenRouter, Tavus, Recall.ai): chave nunca aparece em erro/log, fetch
 * injetável, timeout obrigatório, validação fechada antes da rede.
 *
 * Diferença estrutural: a API da Stripe é form-urlencoded (não JSON), com
 * notação de colchetes para campos aninhados/arrays. `toFormBody` faz essa
 * serialização. `Stripe-Version` é fixada explicitamente (prática
 * recomendada pela própria Stripe): a integração usa a API de Billing
 * Meters (não a `usage_records` legada, removida a partir da versão
 * 2025-03-31.basil, ver docs.stripe.com/billing/subscriptions/usage-based/
 * implementation-guide) para cobrar overage.
 *
 * Modelo de cobrança (docs.stripe.com/billing/subscriptions/build-
 * subscriptions + implementation-guide, confirmado 2026-08-03): cada
 * assinatura tem DOIS itens: um price recorrente "licensed" (mensalidade
 * fixa) e um price "metered" vinculado a um Meter compartilhado
 * (`event_name` único pro produto inteiro; o preço por unidade difere por
 * plano, mas o meter é o mesmo: Stripe agrega os eventos por
 * stripe_customer_id e fatura contra o item metered QUE aquele cliente tem
 * assinado). A unidade cobrada é CONVERSA de vídeo, não minuto. O produto
 * não mede duração real de chamada hoje (gap já declarado em
 * docs/COST_OPTIMIZATION.md), então cobrar por minuto seria uma promessa
 * de precisão que o sistema não cumpre (Art. 16).
 */

export type StripeErrorCode =
  | "missing_api_key"
  | "invalid_request"
  | "provider_rejected"
  | "provider_timeout"
  | "provider_unavailable"
  | "malformed_provider_response";

export class StripeBillingError extends Error {
  readonly code: StripeErrorCode;
  readonly httpStatus: number | null;
  readonly retryAfterSeconds: number | null;
  constructor(code: StripeErrorCode, message: string, httpStatus: number | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "StripeBillingError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface CreateCheckoutSessionRequest {
  /** Durable, server-owned intent that correlates Stripe and database state. */
  readonly checkoutIntentId: string;
  readonly tenantId: string;
  readonly planId: string;
  readonly basePriceId: string;
  readonly overagePriceId: string;
  /** Reaproveita o Customer existente (troca de plano) em vez de criar um novo. */
  readonly existingStripeCustomerId?: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  /** Immutable, second-precision expiry persisted before provider dispatch. */
  readonly expiresAtIso: string;
  /** Chave de idempotência da Stripe: duplo clique/retry/duas abas não criam duas assinaturas. */
  readonly idempotencyKey: string;
}

export interface CheckoutSession {
  readonly sessionId: string;
  readonly checkoutUrl: string;
  readonly expiresAtIso: string;
}

/**
 * Sessão de checkout pra um prospect sem conta/tenant no produto, usada
 * pelo fechamento ao vivo de um closer (D-V2-123), não pelo autosserviço.
 * Sem `checkoutIntentId`/`tenantId`: não existe assinatura durável nem
 * conflito de assinatura concorrente a proteger aqui, só uma sessão avulsa
 * pra uma empresa que ainda não é cliente.
 */
export interface CreateProspectCheckoutSessionRequest {
  readonly basePriceId: string;
  readonly overagePriceId: string;
  readonly prospectEmail: string;
  readonly prospectCompanyName: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly expiresAtIso: string;
  readonly idempotencyKey: string;
}

/**
 * Sessão de Checkout em cobrança direta (Direct charges) numa conta Stripe
 * Connect Standard do TENANT, não da Axtro (ADR-040): o closer fecha e
 * cobra pelo próprio cliente final do tenant. `stripeAccountId` vira o
 * cabeçalho `Stripe-Account` junto da chave de plataforma já existente,
 * `mode: "payment"` (cobrança única, V1 nunca recorrente pro cliente
 * final), um único line item, `applicationFeeAmountCents` opcional (a
 * comissão da Axtro, se houver, decisão comercial fora deste pacote).
 */
export interface CreateConnectedAccountCheckoutSessionRequest {
  readonly reservationId: string;
  readonly tenantId: string;
  readonly stripeAccountId: string;
  readonly priceId: string;
  readonly quantity: number;
  readonly applicationFeeAmountCents?: number;
  readonly contactEmail?: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  /** Immutable, second-precision expiry persisted before provider dispatch, mesmo padrão de CreateCheckoutSessionRequest. O ADR-040 recomenda um prazo curto (poucas horas): decisão do chamador, não deste pacote. */
  readonly expiresAtIso: string;
  /** Chave de idempotência da Stripe: a mesma gravada na reserva (ADR-040), nunca gerada de novo a cada retry. */
  readonly idempotencyKey: string;
}

export interface CreatePortalSessionRequest {
  readonly stripeCustomerId: string;
  readonly returnUrl: string;
}

export interface PortalSession {
  readonly portalUrl: string;
}

export interface ReportOverageUsageRequest {
  readonly stripeCustomerId: string;
  readonly eventName: string;
  /** Unidades de overage deste evento (conversas acima do incluído), inteiro positivo. */
  readonly quantity: number;
  /** Chave de idempotência da Stripe: evita duplicar cobrança em retry. */
  readonly idempotencyKey: string;
  /**
   * Instante atribuído ao evento no Meter, em ISO 8601. Opcional para manter
   * compatibilidade com os chamadores síncronos legados; o outbox durável
   * informa o instante real em que a unidade faturável foi criada.
   */
  readonly eventTimestamp?: string;
}

export interface StripeCatalogPriceExpectation {
  readonly priceId: string;
  readonly unitAmountUsdCents: number;
  readonly usageType: "licensed" | "metered";
}

export interface VerifyStripeBillingCatalogRequest {
  readonly prices: readonly StripeCatalogPriceExpectation[];
  readonly eventName: string;
  readonly livemode: boolean;
}

export interface StripeBillingCatalogReceipt {
  readonly verified: true;
  readonly meterId: string;
  readonly eventName: string;
  readonly livemode: boolean;
  readonly priceCount: number;
}

/**
 * Preflight de preço vivo pro catálogo de checkout do closer (ADR-040): o
 * mesmo raciocínio de `verifyBillingCatalog`, mas contra um preço ÚNICO,
 * de UMA VEZ SÓ (`type: "one_time"`, nunca `recurring`), numa conta
 * CONECTADA do tenant, não na conta da própria Axtro. Chamado duas vezes no
 * fluxo real: no cadastro/atualização do catálogo pelo `tenant_admin`, e de
 * novo imediatamente antes do dispatch de cada reserva (o preço pode ter
 * mudado no dashboard Stripe do tenant entre as duas, às vezes horas
 * depois, por causa da aprovação humana obrigatória).
 */
export interface VerifyConnectedAccountPriceRequest {
  readonly stripeAccountId: string;
  readonly priceId: string;
  readonly expectedUnitAmountCents: number;
  readonly expectedCurrency: string;
}

export interface ConnectedAccountPriceReceipt {
  readonly verified: true;
  readonly priceId: string;
  readonly unitAmountCents: number;
  readonly currency: string;
}

export interface StripeBillingPort {
  readonly providerId: string;
  createCheckoutSession(request: CreateCheckoutSessionRequest): Promise<CheckoutSession>;
  createProspectCheckoutSession(request: CreateProspectCheckoutSessionRequest): Promise<CheckoutSession>;
  createConnectedAccountCheckoutSession(request: CreateConnectedAccountCheckoutSessionRequest): Promise<CheckoutSession>;
  createPortalSession(request: CreatePortalSessionRequest): Promise<PortalSession>;
  reportOverageUsage(request: ReportOverageUsageRequest): Promise<void>;
  verifyBillingCatalog(request: VerifyStripeBillingCatalogRequest): Promise<StripeBillingCatalogReceipt>;
  verifyConnectedAccountPrice(request: VerifyConnectedAccountPriceRequest): Promise<ConnectedAccountPriceReceipt>;
}

export interface StripeAdapterOptions {
  readonly apiKey: string;
  readonly timeoutMs?: number;
  readonly fetchImplementation?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const STRIPE_API_VERSION = "2025-03-31.basil";
const MAX_URL_CHARS = 2000;
const MAX_ID_CHARS = 200;
const MAX_EVENT_NAME_CHARS = 100;
const MAX_RESPONSE_BODY_BYTES = 256 * 1024;
const PRICE_ID_PATTERN = /^price_[A-Za-z0-9]{1,255}$/;
const CUSTOMER_ID_PATTERN = /^cus_[A-Za-z0-9]{1,255}$/;
const CHECKOUT_SESSION_ID_PATTERN = /^cs_(?:test|live)_[A-Za-z0-9_]{1,240}$/;
const CHECKOUT_INTENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROSPECT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_CHARS = 255;
const MAX_COMPANY_NAME_CHARS = 160;
const STRIPE_ACCOUNT_ID_PATTERN = /^acct_[A-Za-z0-9]{1,255}$/;
const CURRENCY_CODE_PATTERN = /^[a-z]{3}$/;
// Same shape as CHECKOUT_INTENT_ID_PATTERN (a UUIDv7): reused below for
// reservationId, a different domain but the same id format this codebase
// generates application-side (D-V2-010).

function isHttpsUrl(value: unknown, maxChars: number): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxChars) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function checkoutExpirySeconds(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/.test(value)) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed % 1000 !== 0) return null;
  return parsed / 1000;
}

function isStripeCheckoutUrl(value: unknown, sessionId: string): value is string {
  if (!isHttpsUrl(value, MAX_URL_CHARS)) return false;
  const parsed = new URL(value);
  return parsed.hostname === "checkout.stripe.com"
    && parsed.username.length === 0
    && parsed.password.length === 0
    && parsed.port.length === 0
    && parsed.pathname.split("/").some((segment) => segment === sessionId);
}

function isStripeBillingPortalUrl(value: unknown): value is string {
  if (!isHttpsUrl(value, MAX_URL_CHARS)) return false;
  const parsed = new URL(value);
  return parsed.hostname === "billing.stripe.com"
    && parsed.username.length === 0
    && parsed.password.length === 0
    && parsed.port.length === 0
    && parsed.hash.length === 0
    && parsed.pathname.startsWith("/p/session/")
    && parsed.pathname.length > "/p/session/".length;
}

async function readBoundedResponseText(response: Response): Promise<string> {
  const contentLength = response.headers?.get?.("content-length");
  if (contentLength !== null && contentLength !== undefined) {
    if (!/^(0|[1-9][0-9]*)$/.test(contentLength) || Number(contentLength) > MAX_RESPONSE_BODY_BYTES) {
      throw new StripeBillingError("malformed_provider_response", "Stripe response exceeded the body limit");
    }
  }
  if (response.body === null || response.body === undefined) {
    // Compatibility for injected test transports; native fetch responses use
    // the bounded stream branch below.
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BODY_BYTES) {
      throw new StripeBillingError("malformed_provider_response", "Stripe response exceeded the body limit");
    }
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0;
  let text = "";
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      totalBytes += next.value.byteLength;
      if (totalBytes > MAX_RESPONSE_BODY_BYTES) {
        await reader.cancel();
        throw new StripeBillingError("malformed_provider_response", "Stripe response exceeded the body limit");
      }
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } catch (error) {
    if (error instanceof StripeBillingError) throw error;
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new StripeBillingError("malformed_provider_response", "Stripe returned non-UTF-8 output");
  } finally {
    reader.releaseLock();
  }
}

/** Serializa um objeto pra form-urlencoded no dialeto da Stripe: `a[b][0][c]=v`. */
function toFormBody(input: Record<string, unknown>): string {
  const pairs: string[] = [];
  function walk(prefix: string, value: unknown): void {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(`${prefix}[${index}]`, item));
      return;
    }
    if (typeof value === "object") {
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        walk(prefix.length === 0 ? key : `${prefix}[${key}]`, nested);
      }
      return;
    }
    pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
  }
  walk("", input);
  return pairs.join("&");
}

export function createStripeBillingPort(options: StripeAdapterOptions): StripeBillingPort {
  const apiKey = typeof options.apiKey === "string" ? options.apiKey.trim() : "";
  if (apiKey.length < 8) throw new StripeBillingError("missing_api_key", "Stripe API key is not configured");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const base = "https://api.stripe.com/v1";

  async function call(
    method: "GET" | "POST",
    path: string,
    body: Record<string, unknown> = {},
    idempotencyKey?: string,
    connectedAccountId?: string,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImplementation(`${base}${path}`, {
        method,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          "Stripe-Version": STRIPE_API_VERSION,
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
          // Cobrança direta (ADR-040): a Checkout Session nasce NA conta
          // conectada do tenant, não na plataforma, quando este header vem
          // junto da chave de plataforma já existente
          // (docs.stripe.com/connect/direct-charges).
          ...(connectedAccountId ? { "Stripe-Account": connectedAccountId } : {}),
        },
        ...(method === "POST" ? { body: toFormBody(body) } : {}),
      });
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof Error && error.name === "AbortError") {
        throw new StripeBillingError("provider_timeout", `Stripe timed out after ${timeoutMs}ms`);
      }
      throw new StripeBillingError("provider_unavailable", "Stripe request failed before a response");
    }
    // O timer segue vivo até o corpo ser consumido: headers rápidos com
    // body pendurado não escapam do timeout (achado P1 da auditoria
    // 2026-08-11, mesmo padrão já corrigido em provider-openrouter e
    // provider-tavus na auditoria 2026-08-02; este header do arquivo já
    // afirmava essa paridade, mas o código não a implementava de verdade).
    try {
      if (!response.ok) {
        const code: StripeErrorCode = response.status >= 500 ? "provider_unavailable" : "provider_rejected";
        const retryAfterHeader = response.headers?.get?.("retry-after") ?? null;
        const retryAfterSeconds = retryAfterHeader !== null && /^(0|[1-9][0-9]*)$/.test(retryAfterHeader)
          ? Math.min(86_400, Number(retryAfterHeader))
          : null;
        throw new StripeBillingError(code, `Stripe respondeu HTTP ${response.status}`, response.status, retryAfterSeconds);
      }
      let text: string;
      try {
        text = await readBoundedResponseText(response);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          throw new StripeBillingError("provider_timeout", `Stripe timed out after ${timeoutMs}ms`);
        }
        throw new StripeBillingError("malformed_provider_response", "Stripe returned non-JSON output");
      }
      try {
        return text.length > 0 ? JSON.parse(text) : null;
      } catch {
        throw new StripeBillingError("malformed_provider_response", "Stripe returned non-JSON output");
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    providerId: "stripe",

    async createCheckoutSession(request: CreateCheckoutSessionRequest): Promise<CheckoutSession> {
      if (!CHECKOUT_INTENT_ID_PATTERN.test(request.checkoutIntentId)) {
        throw new StripeBillingError("invalid_request", "checkoutIntentId must be a UUIDv7");
      }
      if (typeof request.tenantId !== "string" || request.tenantId.length === 0 || request.tenantId.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "tenantId must be 1.." + MAX_ID_CHARS + " chars");
      }
      if (typeof request.planId !== "string" || request.planId.length === 0 || request.planId.length > 64) {
        throw new StripeBillingError("invalid_request", "planId must be 1..64 chars");
      }
      if (!PRICE_ID_PATTERN.test(request.basePriceId) || !PRICE_ID_PATTERN.test(request.overagePriceId)) {
        throw new StripeBillingError("invalid_request", "basePriceId/overagePriceId must be plain Stripe price ids");
      }
      if (request.existingStripeCustomerId !== undefined && !CUSTOMER_ID_PATTERN.test(request.existingStripeCustomerId)) {
        throw new StripeBillingError("invalid_request", "existingStripeCustomerId must be a plain Stripe customer id");
      }
      if (!isHttpsUrl(request.successUrl, MAX_URL_CHARS) || !isHttpsUrl(request.cancelUrl, MAX_URL_CHARS)) {
        throw new StripeBillingError("invalid_request", "successUrl/cancelUrl must be https URLs");
      }
      const expiresAtSeconds = checkoutExpirySeconds(request.expiresAtIso);
      if (expiresAtSeconds === null) {
        throw new StripeBillingError("invalid_request", "expiresAtIso must be a second-precision ISO 8601 instant");
      }
      if (typeof request.idempotencyKey !== "string" || request.idempotencyKey.length === 0 || request.idempotencyKey.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "idempotencyKey is required");
      }

      const payload = await call(
        "POST",
        "/checkout/sessions",
        {
          mode: "subscription",
          client_reference_id: request.checkoutIntentId,
          ...(request.existingStripeCustomerId ? { customer: request.existingStripeCustomerId } : {}),
          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
          expires_at: expiresAtSeconds,
          allow_promotion_codes: true,
          metadata: {
            checkout_intent_id: request.checkoutIntentId,
            tenant_id: request.tenantId,
            plan_id: request.planId,
          },
          line_items: [
            { price: request.basePriceId, quantity: 1 },
            { price: request.overagePriceId },
          ],
          subscription_data: {
            metadata: {
              checkout_intent_id: request.checkoutIntentId,
              tenant_id: request.tenantId,
              plan_id: request.planId,
            },
          },
        },
        request.idempotencyKey,
      );
      const record = (payload ?? {}) as Record<string, unknown>;
      const sessionId = record.id;
      const checkoutUrl = record.url;
      const responseExpirySeconds = record.expires_at;
      if (
        typeof sessionId !== "string"
        || !CHECKOUT_SESSION_ID_PATTERN.test(sessionId)
        || !isStripeCheckoutUrl(checkoutUrl, sessionId)
        || !Number.isInteger(responseExpirySeconds)
        || responseExpirySeconds !== expiresAtSeconds
      ) {
        throw new StripeBillingError("malformed_provider_response", "Stripe checkout session payload has an invalid id/url/expiry");
      }
      return Object.freeze({ sessionId, checkoutUrl, expiresAtIso: request.expiresAtIso });
    },

    async createProspectCheckoutSession(request: CreateProspectCheckoutSessionRequest): Promise<CheckoutSession> {
      if (!PRICE_ID_PATTERN.test(request.basePriceId) || !PRICE_ID_PATTERN.test(request.overagePriceId)) {
        throw new StripeBillingError("invalid_request", "basePriceId/overagePriceId must be plain Stripe price ids");
      }
      if (
        typeof request.prospectEmail !== "string"
        || request.prospectEmail.length === 0
        || request.prospectEmail.length > MAX_EMAIL_CHARS
        || !PROSPECT_EMAIL_PATTERN.test(request.prospectEmail)
      ) {
        throw new StripeBillingError("invalid_request", "prospectEmail must be a plain email address");
      }
      if (
        typeof request.prospectCompanyName !== "string"
        || request.prospectCompanyName.trim().length === 0
        || request.prospectCompanyName.length > MAX_COMPANY_NAME_CHARS
      ) {
        throw new StripeBillingError("invalid_request", "prospectCompanyName must be 1.." + MAX_COMPANY_NAME_CHARS + " chars");
      }
      if (!isHttpsUrl(request.successUrl, MAX_URL_CHARS) || !isHttpsUrl(request.cancelUrl, MAX_URL_CHARS)) {
        throw new StripeBillingError("invalid_request", "successUrl/cancelUrl must be https URLs");
      }
      const expiresAtSeconds = checkoutExpirySeconds(request.expiresAtIso);
      if (expiresAtSeconds === null) {
        throw new StripeBillingError("invalid_request", "expiresAtIso must be a second-precision ISO 8601 instant");
      }
      if (typeof request.idempotencyKey !== "string" || request.idempotencyKey.length === 0 || request.idempotencyKey.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "idempotencyKey is required");
      }

      const payload = await call(
        "POST",
        "/checkout/sessions",
        {
          mode: "subscription",
          customer_email: request.prospectEmail,
          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
          expires_at: expiresAtSeconds,
          allow_promotion_codes: true,
          metadata: {
            prospect_company: request.prospectCompanyName,
            source: "axtro_closer_proposal",
          },
          line_items: [
            { price: request.basePriceId, quantity: 1 },
            { price: request.overagePriceId },
          ],
          subscription_data: {
            metadata: {
              prospect_company: request.prospectCompanyName,
              source: "axtro_closer_proposal",
            },
          },
        },
        request.idempotencyKey,
      );
      const record = (payload ?? {}) as Record<string, unknown>;
      const sessionId = record.id;
      const checkoutUrl = record.url;
      const responseExpirySeconds = record.expires_at;
      if (
        typeof sessionId !== "string"
        || !CHECKOUT_SESSION_ID_PATTERN.test(sessionId)
        || !isStripeCheckoutUrl(checkoutUrl, sessionId)
        || !Number.isInteger(responseExpirySeconds)
        || responseExpirySeconds !== expiresAtSeconds
      ) {
        throw new StripeBillingError("malformed_provider_response", "Stripe checkout session payload has an invalid id/url/expiry");
      }
      return Object.freeze({ sessionId, checkoutUrl, expiresAtIso: request.expiresAtIso });
    },

    async createConnectedAccountCheckoutSession(request: CreateConnectedAccountCheckoutSessionRequest): Promise<CheckoutSession> {
      if (!CHECKOUT_INTENT_ID_PATTERN.test(request.reservationId)) {
        throw new StripeBillingError("invalid_request", "reservationId must be a UUIDv7");
      }
      if (typeof request.tenantId !== "string" || request.tenantId.length === 0 || request.tenantId.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "tenantId must be 1.." + MAX_ID_CHARS + " chars");
      }
      if (!STRIPE_ACCOUNT_ID_PATTERN.test(request.stripeAccountId)) {
        throw new StripeBillingError("invalid_request", "stripeAccountId must be a plain Stripe connected account id");
      }
      if (!PRICE_ID_PATTERN.test(request.priceId)) {
        throw new StripeBillingError("invalid_request", "priceId must be a plain Stripe price id");
      }
      if (!Number.isInteger(request.quantity) || request.quantity < 1 || request.quantity > 100) {
        throw new StripeBillingError("invalid_request", "quantity must be an integer between 1 and 100");
      }
      if (
        request.applicationFeeAmountCents !== undefined
        && (!Number.isInteger(request.applicationFeeAmountCents) || request.applicationFeeAmountCents < 0)
      ) {
        throw new StripeBillingError("invalid_request", "applicationFeeAmountCents must be a non-negative integer");
      }
      if (
        request.contactEmail !== undefined
        && (request.contactEmail.length === 0 || request.contactEmail.length > MAX_EMAIL_CHARS || !PROSPECT_EMAIL_PATTERN.test(request.contactEmail))
      ) {
        throw new StripeBillingError("invalid_request", "contactEmail must be a plain email address");
      }
      if (!isHttpsUrl(request.successUrl, MAX_URL_CHARS) || !isHttpsUrl(request.cancelUrl, MAX_URL_CHARS)) {
        throw new StripeBillingError("invalid_request", "successUrl/cancelUrl must be https URLs");
      }
      const expiresAtSeconds = checkoutExpirySeconds(request.expiresAtIso);
      if (expiresAtSeconds === null) {
        throw new StripeBillingError("invalid_request", "expiresAtIso must be a second-precision ISO 8601 instant");
      }
      if (typeof request.idempotencyKey !== "string" || request.idempotencyKey.length === 0 || request.idempotencyKey.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "idempotencyKey is required");
      }

      const payload = await call(
        "POST",
        "/checkout/sessions",
        {
          mode: "payment",
          // Só cartão: métodos assíncronos da conta conectada (ACH, boleto)
          // emitem checkout.session.completed com payment_status "unpaid", e a
          // reserva viraria payment_completed antes de o dinheiro existir.
          payment_method_types: ["card"],
          ...(request.contactEmail ? { customer_email: request.contactEmail } : {}),
          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
          expires_at: expiresAtSeconds,
          metadata: {
            reservation_id: request.reservationId,
            tenant_id: request.tenantId,
          },
          line_items: [{ price: request.priceId, quantity: request.quantity }],
          ...(request.applicationFeeAmountCents !== undefined
            ? { payment_intent_data: { application_fee_amount: request.applicationFeeAmountCents } }
            : {}),
        },
        request.idempotencyKey,
        request.stripeAccountId,
      );
      const record = (payload ?? {}) as Record<string, unknown>;
      const sessionId = record.id;
      const checkoutUrl = record.url;
      const responseExpirySeconds = record.expires_at;
      if (
        typeof sessionId !== "string"
        || !CHECKOUT_SESSION_ID_PATTERN.test(sessionId)
        || !isStripeCheckoutUrl(checkoutUrl, sessionId)
        || !Number.isInteger(responseExpirySeconds)
        || responseExpirySeconds !== expiresAtSeconds
      ) {
        throw new StripeBillingError("malformed_provider_response", "Stripe connected account checkout session payload has an invalid id/url/expiry");
      }
      return Object.freeze({ sessionId, checkoutUrl, expiresAtIso: request.expiresAtIso });
    },

    async createPortalSession(request: CreatePortalSessionRequest): Promise<PortalSession> {
      if (!CUSTOMER_ID_PATTERN.test(request.stripeCustomerId)) {
        throw new StripeBillingError("invalid_request", "stripeCustomerId must be a plain Stripe customer id");
      }
      if (!isHttpsUrl(request.returnUrl, MAX_URL_CHARS)) {
        throw new StripeBillingError("invalid_request", "returnUrl must be an https URL");
      }
      const payload = await call("POST", "/billing_portal/sessions", {
        customer: request.stripeCustomerId,
        return_url: request.returnUrl,
      });
      const record = (payload ?? {}) as Record<string, unknown>;
      const portalUrl = record.url;
      if (!isStripeBillingPortalUrl(portalUrl)) {
        throw new StripeBillingError("malformed_provider_response", "Stripe portal session payload has no url");
      }
      return Object.freeze({ portalUrl });
    },

    async reportOverageUsage(request: ReportOverageUsageRequest): Promise<void> {
      if (!CUSTOMER_ID_PATTERN.test(request.stripeCustomerId)) {
        throw new StripeBillingError("invalid_request", "stripeCustomerId must be a plain Stripe customer id");
      }
      if (typeof request.eventName !== "string" || request.eventName.length === 0 || request.eventName.length > MAX_EVENT_NAME_CHARS) {
        throw new StripeBillingError("invalid_request", "eventName must be 1.." + MAX_EVENT_NAME_CHARS + " chars");
      }
      if (!Number.isInteger(request.quantity) || request.quantity <= 0 || request.quantity > 100_000) {
        throw new StripeBillingError("invalid_request", "quantity must be a positive integer");
      }
      if (typeof request.idempotencyKey !== "string" || request.idempotencyKey.length === 0 || request.idempotencyKey.length > MAX_ID_CHARS) {
        throw new StripeBillingError("invalid_request", "idempotencyKey is required");
      }
      let timestamp: number | undefined;
      if (request.eventTimestamp !== undefined) {
        const parsed = Date.parse(request.eventTimestamp);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new StripeBillingError("invalid_request", "eventTimestamp must be a valid ISO 8601 instant");
        }
        timestamp = Math.floor(parsed / 1000);
      }
      const { eventName, stripeCustomerId, quantity } = request;
      const response = await call(
        "POST",
        "/billing/meter_events",
        {
          event_name: eventName,
          payload: { stripe_customer_id: stripeCustomerId, value: quantity },
          ...(timestamp === undefined ? {} : { timestamp }),
        },
        request.idempotencyKey,
      );
      // Keep the wire body stable for replays. Stripe generates the identifier
      // when omitted. Its echo proves intake only, never invoice settlement.
      const event = (response ?? {}) as Record<string, unknown>;
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (
        event.object !== "billing.meter_event"
        || event.event_name !== eventName
        || typeof event.identifier !== "string" || !event.identifier.trim()
        || typeof event.livemode !== "boolean"
        || (/^(sk|rk)_test_/.test(apiKey) && event.livemode)
        || (/^(sk|rk)_live_/.test(apiKey) && !event.livemode)
        || typeof event.timestamp !== "number" || !Number.isSafeInteger(event.timestamp) || event.timestamp < 0
        || (timestamp !== undefined && event.timestamp !== timestamp)
        || payload.stripe_customer_id !== stripeCustomerId
        || payload.value !== String(quantity)
      ) {
        throw new StripeBillingError("malformed_provider_response", "Stripe returned a missing or mismatched meter event");
      }
    },

    async verifyBillingCatalog(request: VerifyStripeBillingCatalogRequest): Promise<StripeBillingCatalogReceipt> {
      if (
        !Array.isArray(request.prices)
        || request.prices.length < 1
        || request.prices.length > 20
        || typeof request.eventName !== "string"
        || request.eventName.length < 1
        || request.eventName.length > MAX_EVENT_NAME_CHARS
        || typeof request.livemode !== "boolean"
      ) {
        throw new StripeBillingError("invalid_request", "Stripe billing catalog expectation is invalid");
      }
      const uniqueIds = new Set<string>();
      let meterId: string | null = null;
      for (const expected of request.prices) {
        if (
          !PRICE_ID_PATTERN.test(expected.priceId)
          || !Number.isInteger(expected.unitAmountUsdCents)
          || expected.unitAmountUsdCents < 1
          || expected.unitAmountUsdCents > 100_000_000
          || (expected.usageType !== "licensed" && expected.usageType !== "metered")
          || uniqueIds.has(expected.priceId)
        ) {
          throw new StripeBillingError("invalid_request", "Stripe billing catalog contains an invalid or duplicate price expectation");
        }
        uniqueIds.add(expected.priceId);
        const payload = await call("GET", `/prices/${expected.priceId}`);
        const price = (payload ?? {}) as Record<string, unknown>;
        const recurring = price.recurring as Record<string, unknown> | null;
        if (
          price.id !== expected.priceId
          || price.object !== "price"
          || price.active !== true
          || price.currency !== "usd"
          || price.livemode !== request.livemode
          || price.type !== "recurring"
          || price.billing_scheme !== "per_unit"
          || price.unit_amount !== expected.unitAmountUsdCents
          || recurring === null
          || typeof recurring !== "object"
          || recurring.interval !== "month"
          || recurring.interval_count !== 1
          || recurring.usage_type !== expected.usageType
        ) {
          throw new StripeBillingError("invalid_request", `Stripe price ${expected.priceId} does not match the versioned catalog`);
        }
        if (expected.usageType === "licensed") {
          if (recurring.meter !== null && recurring.meter !== undefined) {
            throw new StripeBillingError("invalid_request", `Stripe base price ${expected.priceId} unexpectedly references a meter`);
          }
        } else {
          if (typeof recurring.meter !== "string" || recurring.meter.length < 5 || recurring.meter.length > MAX_ID_CHARS) {
            throw new StripeBillingError("invalid_request", `Stripe overage price ${expected.priceId} has no meter`);
          }
          if (meterId !== null && meterId !== recurring.meter) {
            throw new StripeBillingError("invalid_request", "Stripe overage prices do not share one meter");
          }
          meterId = recurring.meter;
        }
      }
      if (meterId === null) {
        throw new StripeBillingError("invalid_request", "Stripe billing catalog has no metered overage price");
      }
      const meterPayload = await call("GET", `/billing/meters/${encodeURIComponent(meterId)}`);
      const meter = (meterPayload ?? {}) as Record<string, unknown>;
      const aggregation = meter.default_aggregation as Record<string, unknown> | null;
      const customerMapping = meter.customer_mapping as Record<string, unknown> | null;
      const valueSettings = meter.value_settings as Record<string, unknown> | null;
      if (
        meter.id !== meterId
        || meter.object !== "billing.meter"
        || meter.status !== "active"
        || meter.event_name !== request.eventName
        || meter.livemode !== request.livemode
        || aggregation?.formula !== "sum"
        || customerMapping?.type !== "by_id"
        || customerMapping?.event_payload_key !== "stripe_customer_id"
        || valueSettings?.event_payload_key !== "value"
      ) {
        throw new StripeBillingError("invalid_request", "Stripe meter does not match the versioned billing catalog");
      }
      return Object.freeze({
        verified: true,
        meterId,
        eventName: request.eventName,
        livemode: request.livemode,
        priceCount: request.prices.length,
      });
    },

    async verifyConnectedAccountPrice(request: VerifyConnectedAccountPriceRequest): Promise<ConnectedAccountPriceReceipt> {
      if (!STRIPE_ACCOUNT_ID_PATTERN.test(request.stripeAccountId)) {
        throw new StripeBillingError("invalid_request", "stripeAccountId must be a plain Stripe connected account id");
      }
      if (!PRICE_ID_PATTERN.test(request.priceId)) {
        throw new StripeBillingError("invalid_request", "priceId must be a plain Stripe price id");
      }
      if (!Number.isInteger(request.expectedUnitAmountCents) || request.expectedUnitAmountCents < 1 || request.expectedUnitAmountCents > 99_999_999) {
        throw new StripeBillingError("invalid_request", "expectedUnitAmountCents must be a positive integer");
      }
      if (!CURRENCY_CODE_PATTERN.test(request.expectedCurrency)) {
        throw new StripeBillingError("invalid_request", "expectedCurrency must be a lowercase 3-letter ISO currency code");
      }
      const payload = await call("GET", `/prices/${request.priceId}`, {}, undefined, request.stripeAccountId);
      const price = (payload ?? {}) as Record<string, unknown>;
      if (
        price.id !== request.priceId
        || price.object !== "price"
        || price.active !== true
        || price.type !== "one_time"
        || price.currency !== request.expectedCurrency
        || price.unit_amount !== request.expectedUnitAmountCents
      ) {
        throw new StripeBillingError("invalid_request", `Stripe price ${request.priceId} on the connected account does not match the cached checkout catalog`);
      }
      return Object.freeze({
        verified: true,
        priceId: request.priceId,
        unitAmountCents: request.expectedUnitAmountCents,
        currency: request.expectedCurrency,
      });
    },
  });
}

// ---------------------------------------------------------------------------
// OAuth de Stripe Connect: code de autorização -> stripe_user_id (ADR-040)
// ---------------------------------------------------------------------------
//
// Fonte consultada (2026-09-18, doc real, não memória de treino):
// docs.stripe.com/connect/oauth-standard-accounts e
// docs.stripe.com/connect/oauth-reference.
//
// NOTA IMPORTANTE encontrada na própria doc, que não estava no ADR-040
// original: "OAuth isn't recommended for new Connect platforms. We
// recommend using Connect Onboarding for Standard accounts instead."
// A Stripe está deprecando este fluxo em favor de Account Links/onboarding
// embutido. O ADR-040 já decidiu (revisado e aceito) usar OAuth Standard, e
// trocar o mecanismo de conexão é uma decisão de arquitetura maior que este
// pacote não toma sozinho -- implementado como o ADR pede, mas Fernando
// precisa saber disso antes do gate de segurança/compliance pré-lançamento.
//
// POST https://connect.stripe.com/oauth/token: autenticado por HTTP Basic
// Auth com a chave secreta da PLATAFORMA como usuário e senha vazia (não um
// client_secret separado -- o exemplo curl da própria doc usa `-u sk_...:`,
// não um client_id/client_secret de OAuth tradicional). Corpo
// `code`+`grant_type=authorization_code`. A doc também documenta
// explicitamente: "Per OAuth v2, this endpoint isn't idempotent. Consuming
// an authorization code more than once revokes the account connection" --
// por isso esta função nunca deve ser chamada mais de uma vez para o mesmo
// `code` (responsabilidade do chamador, a rota de callback OAuth do
// portal).
//
// A resposta inclui `access_token`/`stripe_publishable_key`/`refresh_token`,
// mas a própria doc marca os três como "Obsoleto" (usar o header
// `Stripe-Account` com a chave da própria plataforma no lugar). Esta função
// não lê nenhum dos três -- o tipo de retorno nem tem esses campos --
// reforçando estruturalmente a decisão do ADR-040 de nunca persistir
// credencial por tenant: só `stripeAccountId` (o `stripe_user_id`, não
// secreto) sai desta função.
const CONNECT_TOKEN_ENDPOINT = "https://connect.stripe.com/oauth/token";
const CONNECT_DEAUTHORIZE_ENDPOINT = "https://connect.stripe.com/oauth/deauthorize";
const CONNECT_AUTHORIZATION_CODE_PATTERN = /^[A-Za-z0-9_]{1,255}$/;
const CONNECT_CLIENT_ID_PATTERN = /^ca_[A-Za-z0-9]{1,255}$/;

function basicAuthHeader(secretKey: string): string {
  return `Basic ${Buffer.from(`${secretKey}:`, "utf8").toString("base64")}`;
}

export interface StripeConnectAuthorizationCodeExchangeOptions {
  /** Chave secreta da própria plataforma Axtro (STRIPE_SECRET_KEY), nunca uma credencial por tenant. */
  readonly platformSecretKey: string;
  /** O `code` de uso único devolvido pela Stripe no redirect de volta pro `redirect_uri`. Nunca logado por este pacote nem por quem o chama. */
  readonly code: string;
  readonly timeoutMs?: number;
  readonly fetchImplementation?: typeof fetch;
}

export interface StripeConnectAuthorizationCodeExchangeResult {
  readonly stripeAccountId: string;
  readonly livemode: boolean;
}

function validateConnectAuthorizationCodeExchangeOptions(
  options: StripeConnectAuthorizationCodeExchangeOptions,
): { platformSecretKey: string; code: string } {
  const platformSecretKey = typeof options.platformSecretKey === "string" ? options.platformSecretKey.trim() : "";
  const code = typeof options.code === "string" ? options.code.trim() : "";
  if (platformSecretKey.length < 8) {
    throw new StripeBillingError("missing_api_key", "Stripe API key is not configured");
  }
  if (!CONNECT_AUTHORIZATION_CODE_PATTERN.test(code)) {
    throw new StripeBillingError("invalid_request", "code must be the plain authorization code Stripe returned");
  }
  return { platformSecretKey, code };
}

/**
 * Troca o `code` de autorização inicial (fluxo de callback OAuth do portal,
 * fora deste pacote) pelo `stripe_user_id` (id da conta conectada). Espelha
 * `exchangeGoogleAuthorizationCode` de `@axtro/provider-google-calendar`
 * deliberadamente: mesmo `fetchImplementation` injetável, mesmo timeout com
 * corpo pendurado, mesmo formato de erro tipado.
 */
export async function exchangeStripeConnectAuthorizationCode(
  options: StripeConnectAuthorizationCodeExchangeOptions,
): Promise<StripeConnectAuthorizationCodeExchangeResult> {
  const { platformSecretKey, code } = validateConnectAuthorizationCodeExchangeOptions(options);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImplementation = options.fetchImplementation ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImplementation(CONNECT_TOKEN_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: basicAuthHeader(platformSecretKey),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ code, grant_type: "authorization_code" }).toString(),
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof Error && error.name === "AbortError") {
      throw new StripeBillingError("provider_timeout", `Stripe Connect OAuth token endpoint timed out after ${timeoutMs}ms`);
    }
    throw new StripeBillingError("provider_unavailable", "Stripe Connect OAuth token endpoint request failed before a response");
  }
  try {
    let text: string;
    try {
      text = await readBoundedResponseText(response);
    } catch (error) {
      if (error instanceof StripeBillingError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new StripeBillingError("provider_timeout", `Stripe Connect OAuth token endpoint timed out after ${timeoutMs}ms`);
      }
      throw new StripeBillingError("malformed_provider_response", "Stripe Connect OAuth token endpoint returned unreadable output");
    }
    let record: Record<string, unknown> = {};
    if (text.length > 0) {
      try {
        record = (JSON.parse(text) ?? {}) as Record<string, unknown>;
      } catch {
        if (response.ok) throw new StripeBillingError("malformed_provider_response", "Stripe Connect OAuth token endpoint returned non-JSON output");
      }
    }
    if (!response.ok) {
      const errorCode: StripeErrorCode = response.status >= 500 ? "provider_unavailable" : "provider_rejected";
      const reason = typeof record.error === "string" ? record.error : `HTTP ${response.status}`;
      throw new StripeBillingError(errorCode, `Stripe Connect OAuth token endpoint rejected the authorization code exchange (${reason})`, response.status);
    }
    const stripeAccountId = record.stripe_user_id;
    const livemode = record.livemode;
    if (
      typeof stripeAccountId !== "string" || !STRIPE_ACCOUNT_ID_PATTERN.test(stripeAccountId)
      || typeof livemode !== "boolean"
    ) {
      throw new StripeBillingError("malformed_provider_response", "Stripe Connect OAuth token payload is incomplete");
    }
    return Object.freeze({ stripeAccountId, livemode });
  } finally {
    clearTimeout(timer);
  }
}

export interface DeauthorizeStripeConnectAccountOptions {
  readonly platformSecretKey: string;
  readonly connectClientId: string;
  readonly stripeAccountId: string;
  readonly timeoutMs?: number;
  readonly fetchImplementation?: typeof fetch;
}

/**
 * Revoga o acesso da plataforma Axtro a uma conta conectada
 * (`POST /oauth/deauthorize`), chamado pelo disconnect (ADR-040). Nunca
 * lança se a Stripe já não reconhece a conta (idempotente do ponto de vista
 * do chamador): `invalid_client`/`invalid_grant` da Stripe para uma conta já
 * desconectada é tratado como sucesso, mesmo espírito de "desconectar de
 * novo é idempotente" já aplicado ao resto do produto.
 */
export async function deauthorizeStripeConnectAccount(
  options: DeauthorizeStripeConnectAccountOptions,
): Promise<void> {
  const platformSecretKey = typeof options.platformSecretKey === "string" ? options.platformSecretKey.trim() : "";
  const connectClientId = typeof options.connectClientId === "string" ? options.connectClientId.trim() : "";
  const stripeAccountId = typeof options.stripeAccountId === "string" ? options.stripeAccountId.trim() : "";
  if (platformSecretKey.length < 8) throw new StripeBillingError("missing_api_key", "Stripe API key is not configured");
  if (!CONNECT_CLIENT_ID_PATTERN.test(connectClientId)) throw new StripeBillingError("invalid_request", "connectClientId must be a plain Stripe Connect client id");
  if (!STRIPE_ACCOUNT_ID_PATTERN.test(stripeAccountId)) throw new StripeBillingError("invalid_request", "stripeAccountId must be a plain Stripe connected account id");

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImplementation = options.fetchImplementation ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImplementation(CONNECT_DEAUTHORIZE_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: basicAuthHeader(platformSecretKey),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ client_id: connectClientId, stripe_user_id: stripeAccountId }).toString(),
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof Error && error.name === "AbortError") {
      throw new StripeBillingError("provider_timeout", `Stripe Connect OAuth deauthorize endpoint timed out after ${timeoutMs}ms`);
    }
    throw new StripeBillingError("provider_unavailable", "Stripe Connect OAuth deauthorize endpoint request failed before a response");
  }
  try {
    let text: string;
    try {
      text = await readBoundedResponseText(response);
    } catch {
      text = "";
    }
    if (!response.ok) {
      let record: Record<string, unknown> = {};
      try {
        record = text.length > 0 ? ((JSON.parse(text) ?? {}) as Record<string, unknown>) : {};
      } catch {
        record = {};
      }
      if (record.error === "invalid_client" || record.error === "invalid_grant") return;
      const errorCode: StripeErrorCode = response.status >= 500 ? "provider_unavailable" : "provider_rejected";
      const reason = typeof record.error === "string" ? record.error : `HTTP ${response.status}`;
      throw new StripeBillingError(errorCode, `Stripe Connect OAuth deauthorize endpoint rejected the request (${reason})`, response.status);
    }
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Modo fake determinístico -- OAuth de Stripe Connect (sem rede)
// ---------------------------------------------------------------------------

export function stripeConnectFakeProvidersEnabled(): boolean {
  return process.env.PORTAL_FAKE_PROVIDERS === "1";
}

const FAKE_STRIPE_CONNECT_ACCOUNT_ID = "acct_FakeStripeConnectDemo1";

export interface FakeStripeConnectAuthorizationCodeExchangeOptions {
  readonly livemode?: boolean;
}

/**
 * Contrato determinístico igual ao dos outros fakes do repo: mesmo input ->
 * mesmo resultado, sem rede, reaplicando a mesma validação do modo real.
 */
export function createFakeStripeConnectAuthorizationCodeExchange(
  fakeOptions: FakeStripeConnectAuthorizationCodeExchangeOptions = {},
): (options: StripeConnectAuthorizationCodeExchangeOptions) => Promise<StripeConnectAuthorizationCodeExchangeResult> {
  const livemode = fakeOptions.livemode === true;
  return async (options: StripeConnectAuthorizationCodeExchangeOptions): Promise<StripeConnectAuthorizationCodeExchangeResult> => {
    validateConnectAuthorizationCodeExchangeOptions(options);
    return Object.freeze({ stripeAccountId: FAKE_STRIPE_CONNECT_ACCOUNT_ID, livemode });
  };
}

export function createFakeDeauthorizeStripeConnectAccount(): (options: DeauthorizeStripeConnectAccountOptions) => Promise<void> {
  return async (): Promise<void> => {};
}
