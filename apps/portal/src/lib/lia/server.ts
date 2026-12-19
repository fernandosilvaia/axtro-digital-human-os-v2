import { createHash, randomUUID } from "node:crypto";
import { rateLimitClientIp } from "../auth-request-origin.ts";
import { visitorOrigin } from "../i18n/geo.ts";
import { marketFor, type Market } from "../i18n/region.ts";
import { readBoundedTextBody } from "../http/read-bounded-body.ts";
import { deployedPublicOrigin } from "../public-origin.ts";
import { isRateLimited } from "../rate-limit.ts";
import { validConsent, type LiaConsent, type LiaLanguage } from "./consent.ts";
import { personaFor } from "./persona.ts";

const publicOrigin = "https://closer.axtroai.com";
const privateOrigin = "http://127.0.0.1:3192";
const keyPattern = /^[!-~]{16,2048}$/;

export function liaOrigin(env: NodeJS.ProcessEnv = process.env) {
  if (env.PORTAL_FAKE_PROVIDERS?.trim() === "1") return null;
  if (env.LIA_HERO_MODE === "private" && !env.RAILWAY_PROJECT_ID && !env.PORTAL_PUBLIC_URL &&
      keyPattern.test(env.LIA_DEV_KEY ?? "")) return privateOrigin;
  if (env.LIA_HERO_MODE === "canary" && deployedPublicOrigin(env) === publicOrigin &&
      env.NEXT_PUBLIC_SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim() &&
      keyPattern.test(env.CLOSER_LIA_ANAM_API_KEY ?? "")) return publicOrigin;
  return null;
}

// Only the loopback preview uses a process-local receipt. A deployment requires the durable RPC.
// Short-lived backstop per edge address. Only accepted slots enter this map (at most 20 per 31-day window).
const admissions = new Map<string, number[]>();
const privateReceipts = new Set<string>();
function reservePreview(id: string) {
  if (privateReceipts.size >= 2 || privateReceipts.has(id)) return false;
  privateReceipts.add(id);
  return true;
}

// A tabela de preços que a Lia cita segue o país do visitante, como a página.
// Sem país conhecido vale o padrão do idioma. Mandarim mantém a tabela do Brasil.
export function liaMarket(language: LiaLanguage, headers: Headers): Market {
  return marketFor(language === "zh" ? "pt" : language, visitorOrigin(headers).country);
}

export async function issueSession(key: string, trace: string, request = fetch, language: LiaLanguage = "pt",
  market: Market = "br") {
  const result = await request("https://api.anam.ai/v1/auth/session-token", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      clientLabel: "closer-hero-" + trace,
      maxSessions: 1, expiresInSeconds: 120,
      sessionOptions: { dataRetention: { recording: false, transcripts: false } },
      personaConfig: personaFor(language, market),
    }),
  });
  if (!result.ok) throw new Error("unavailable");
  const { sessionToken } = await result.json();
  if (typeof sessionToken !== "string" || !/^[A-Za-z0-9_.-]{16,16384}$/.test(sessionToken)
      || sessionToken.includes(key)) throw new Error("invalid");
  return sessionToken;
}

type Reservation = (consent: LiaConsent) => Promise<boolean>;
export async function admit(request: Request, reserve: Reservation,
  env: NodeJS.ProcessEnv = process.env, provider = issueSession) {
  const start = performance.now();
  const trace = randomUUID();
  const headers = { "Cache-Control": "private, no-store", "X-Request-Id": trace };
  const fail = (status: number) => new Response(null, { status, headers });
  const origin = liaOrigin(env);
  if (!origin) return fail(503);
  const h = request.headers;
  if (h.get("origin") !== origin || h.get("host") !== new URL(origin).host ||
      (h.has("sec-fetch-site") && h.get("sec-fetch-site") !== "same-origin")) return fail(403);
  if (h.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") return fail(415);
  const ip = rateLimitClientIp(h.get("x-forwarded-for"), h.get("x-real-ip"));
  if (isRateLimited("lia:" + ip, 60_000, 4) || isRateLimited("lia:all:minute", 60_000, 40)) return fail(429);
  const body = await readBoundedTextBody(request, 512);
  if (!body.ok) return fail(body.reason === "too_large" ? 413 : 400);
  let consent: unknown;
  try { consent = JSON.parse(body.text); } catch { return fail(400); }
  if (!validConsent(consent)) return fail(400);
  if (request.signal.aborted) return fail(503);

  const isPrivate = origin === privateOrigin;
  const now = Date.now();
  const network = createHash("sha256").update(ip).digest("hex");
  const recent = (admissions.get(network) ?? []).filter(t => now - t < 86_400_000);
  if (recent.length >= 2) return fail(429);
  let stage = "reservation";
  try {
    const accepted = isPrivate ? reservePreview(consent.requestId) : await reserve(consent);
    if (!accepted) return fail(429);
    admissions.set(network, [...recent, now]);
    if (request.signal.aborted) return fail(503);
    const reservedMs = Math.round(performance.now() - start);
    stage = "authorization";
    const key = isPrivate ? env.LIA_DEV_KEY : env.CLOSER_LIA_ANAM_API_KEY;
    const receipt = createHash("sha256").update(consent.requestId).digest("hex").slice(0, 32);
    const sessionToken = await provider(key!, receipt, fetch, consent.language, liaMarket(consent.language ?? "pt", h));
    console.info("lia.authorized", { trace, receipt, reservedMs, totalMs: Math.round(performance.now() - start) });
    return Response.json({ sessionToken }, { status: 201, headers });
  } catch {
    // Ambiguous failures still consume the permit. Never log the upstream error or retry.
    console.warn("lia.unavailable", { trace, stage });
    return fail(503);
  }
}
