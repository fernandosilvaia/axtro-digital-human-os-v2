import { createHmac, randomUUID } from "node:crypto";
import { SITE_NAME, SITE_URL } from "../../lib/site.ts";
import { contact, fields, hours, locales, markets, normalizePhone, workingDay, plans, preferredDates, type ContactStatus, type Field } from "./contract.ts";

// Rótulos do aviso interno, que é sempre lido pela equipe em português.
const MARKET_LABEL = { br: "Brasil (R$)", latam: "América Latina (US$)", us: "Estados Unidos e demais países (US$)" } as const;
const MARKET_DESK = { br: "Closer Brasil", latam: "Closer LatAm", us: "Closer EUA" } as const;
const LOCALE_LABEL = { pt: "Português", en: "Inglês", es: "Espanhol" } as const;

function parse(form: FormData, now: Date) {
  const data = new Map<Field, string>();
  if (!(form instanceof FormData)) return "invalid";
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string") return "invalid";
    if (key.startsWith("$ACTION_")) continue;
    const field = key as Field;
    if (!fields.includes(field) || data.has(field) || value.length > 254 || /\p{C}/u.test(value)) return "invalid";
    data.set(field, value.trim());
  }
  const name = data.get("name") ?? "";
  const company = data.get("company") ?? "";
  const email = data.get("email")?.toLowerCase() ?? "";
  const plan = data.get("plan") ?? "";
  const intent = data.get("intent");
  // Campos ocultos opcionais. Ausentes, valem os do site em português do Brasil.
  const market = markets.find(item => item === (data.get("market") ?? "br"));
  const locale = locales.find(item => item === (data.get("locale") ?? "pt"));
  if (!market || !locale) return "invalid";
  const phone = normalizePhone(data.get("phone") ?? "", market);
  const date = data.get("date");
  const period = data.get("period");
  if (data.get("website") !== "" || data.get("consent") !== "contact"
    || !/^[\p{L}][\p{L}\p{M} ’'.-]{1,79}$/u.test(name)
    || (intent === "info" && (data.has("phone") || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &’'.,()-]{0,99}$/u.test(company)))
    || (intent === "test" && (data.has("company") || !phone))
    || !/^[a-z0-9_+.'-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(email)
    || email.startsWith(".") || email.includes(".@") || email.includes("..")
    || email.split("@")[1]?.split(".").some(label => label.length > 63 || label.startsWith("-") || label.endsWith("-"))
    || (plan && !plans.some(item => item === plan))
    || (intent !== "test" && intent !== "info")) return "invalid";

  let preference = "";
  if (intent === "test") {
    const { min, max } = preferredDates(now);
    if (!date || date < min || date > max || !workingDay(date) || !period || !hours.includes(period)) return "date";
    preference = date.split("-").reverse().join("/") + " · " + period + " (Brasília), 30 minutos";
  } else if (date !== undefined || period !== undefined) return "invalid";
  return { name, company, phone, email, plan, preference, date, period, market, locale };
}

type Delivery = {
  origin: string | null;
  site: string | null;
  key: string | undefined;
  fake: boolean;
  now: Date;
  send: typeof fetch;
  hold: (day: string, slot: string, receipt: string) => Promise<boolean>;
  confirm: (receipt: string) => Promise<boolean>;
};

const hour = 3_600_000;

// Each warm process retains at most 100 keyed fingerprints. The reservation
// is synchronous before the first await. Errors still consume the rate budget.
export function createDelivery() {
  let attempts: { at: number; address: string; fingerprint: string; accepted: boolean }[] = [];
  return async (form: FormData, { origin, site, key, fake, now, send, hold, confirm }: Delivery): Promise<ContactStatus> => {
    const local = !key && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin ?? "");
    if ((origin !== SITE_URL && !local) || site !== "same-origin") return "unavailable";
    const data = parse(form, now);
    if (typeof data === "string") return data;
    if (fake || !key?.trim()) return "unavailable";

    const hash = (input: string) => createHmac("sha256", key).update(input).digest("hex");
    const address = hash(data.email);
    const fingerprint = hash(JSON.stringify(data));
    const at = now.getTime();
    attempts = attempts.filter(entry => at - entry.at < 24 * hour);
    const recent = attempts.filter(entry => at - entry.at < hour);
    if (attempts.some(entry => entry.fingerprint === fingerprint && (entry.accepted || at - entry.at < 30_000))
      || attempts.length >= 100 || recent.length >= 20
      || recent.filter(entry => entry.address === address).length >= 2) return "unavailable";
    const attempt = { at, address, fingerprint, accepted: false };
    attempts.push(attempt);
    const receipt = randomUUID();
    let notified = false;
    try {
      if (data.date && data.period && !await hold(data.date, data.period, receipt)) return "taken";
      const response = await send("https://api.resend.com/emails", {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
          "Idempotency-Key": "closer-br/" + fingerprint,
        },
        body: JSON.stringify({
          from: SITE_NAME + " <no-reply@axtroai.com>",
          to: [contact],
          subject: data.preference ? MARKET_DESK[data.market] + " · Conversa com especialista"
            : data.plan ? MARKET_DESK[data.market] + " · Pedido de proposta · " + data.plan : MARKET_DESK[data.market] + " · Pedido de informações",
          text: [
            "Pedido pelo site do " + MARKET_DESK[data.market] + ". Contato autorizado apenas para este pedido.",
            "Nome: " + data.name, "E-mail: " + data.email,
            data.phone ? "Telefone: " + data.phone : "Empresa: " + data.company,
            "Plano de interesse: " + (data.plan || "A definir"),
            "Tabela de preços: " + MARKET_LABEL[data.market],
            "Idioma do site: " + LOCALE_LABEL[data.locale],
            data.preference ? "Ligação com especialista. Horário: " + data.preference
              : data.plan ? "Solicita proposta por e-mail." : "Solicita informações por e-mail.",
          ].join("\n"),
        }),
      });
      if (!response.ok) return "unavailable";
      const result = await response.json();
      if (typeof result?.id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(result.id) || result.error) return "unavailable";
      notified = true;
      if (data.date && !await confirm(receipt)) return "uncertain";
      attempt.accepted = true;
      if (data.date) return "booked";
      return "accepted";
    } catch {
      return notified ? "uncertain" : "unavailable";
    }
  };
}
