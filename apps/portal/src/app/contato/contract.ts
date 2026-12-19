import schema from "./schedule.schema.json" with { type: "json" };
import type { Locale, Market } from "../../lib/i18n/region.ts";

// The browser can only choose a published Axtro slot. No external calendar identifiers.
export const plans = ["Essencial", "Comercial", "Equipe", "Operação dedicada", "Sob medida"] as const;
export const fields = ["name", "company", "phone", "email", "intent", "plan", "date", "period", "consent", "website", "market", "locale"] as const;
export type Field = (typeof fields)[number];
export type ContactStatus = "idle" | "invalid" | "date" | "unavailable" | "accepted" | "taken" | "booked" | "uncertain";
export const contact = "fernando@axtroai.com";
export const hours = schema.items.enum;
// Mercado e idioma do pedido. Só rotulam o aviso interno e o DDI padrão do telefone.
export const markets: readonly Market[] = ["br", "latam", "us"];
export const locales: readonly Locale[] = ["pt", "en", "es"];
export function validSlots(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= schema.maxItems && new Set(value).size === value.length &&
    value.every(hour => typeof hour === "string" && hours.includes(hour));
}

export function workingDay(day: string) {
  const d = new Date(day);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(+d) && d.toISOString().slice(0,10) === day &&
    d.getUTCDay() > 0 && d.getUTCDay() < 6 &&
    !["01-01","04-21","05-01","09-07","10-12","11-02","11-15","11-20","12-25"].includes(day.slice(5));
}

/** Instante real de um horário publicado. A agenda é sempre no horário de Brasília. */
export function slotStart(day: string, time: string) {
  return new Date(day + "T" + time + ":00-03:00");
}

export function calendarFile(day: string, time: string, now: Date,
  text = { summary: "Conversa com especialista da Axtro", description: "A equipe do Closer vai ligar para o telefone informado." }) {
  if (!workingDay(day) || !hours.includes(time)) throw new Error("invalid slot");
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
  const plain = (value: string) => value.replace(/[\r\n\\;,]/g, " ");
  const start = slotStart(day, time);
  return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Axtro//Closer//PT","BEGIN:VEVENT",
    "UID:closer-" + stamp(start) + "@axtroai.com","DTSTAMP:" + stamp(now),"DTSTART:" + stamp(start),
    "DTEND:" + stamp(new Date(+start + 1800000)), "SUMMARY:" + plain(text.summary),
    "DESCRIPTION:" + plain(text.description),
    "END:VEVENT","END:VCALENDAR",""].join("\r\n");
}

// Sem "+", o número é lido no plano de numeração do mercado: Brasil (+55) ou
// Estados Unidos e Canadá (+1). Na América Latina o código do país é obrigatório.
export function normalizePhone(value: string, market: Market = "br") {
  if (value.length > 25 || !/^\+?[0-9 ().-]+$/.test(value)) return;
  const digits = value.replace(/\D/g, "");
  if (!/^[1-9]\d{9,14}$/.test(digits) || /^(.)\1+$/.test(digits)) return;
  if (value.startsWith("+")) return "+" + digits;
  if (market === "us") {
    if (/^[2-9]\d{9}$/.test(digits)) return "+1" + digits;
    if (/^1[2-9]\d{9}$/.test(digits)) return "+" + digits;
    return;
  }
  if (market === "latam") return;
  if (digits.length === 10 || digits.length === 11) return "+55" + digits;
  if (/^55\d{10,11}$/.test(digits)) return "+" + digits;
}

export function preferredDates(now: Date) {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const offset = (days: number) => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  return { min: offset(1), max: offset(60) };
}
