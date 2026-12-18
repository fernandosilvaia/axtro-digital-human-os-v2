// Private form contract (ADR 065). No arbitrary message, tenant, address for
// delivery, calendar action or billing instruction can come from the browser.
export const plans = ["Essencial", "Comercial", "Equipe", "Sob medida"] as const;
export const fields = ["name", "company", "phone", "email", "intent", "plan", "date", "period", "consent", "website"] as const;
export type Field = (typeof fields)[number];
export type ContactStatus = "idle" | "invalid" | "date" | "unavailable" | "accepted";
export const contact = "fernando@axtroai.com";
export const hours = ["09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"] as const;

export function normalizePhone(value: string) {
  if (value.length > 25 || !/^\+?[0-9 ().-]+$/.test(value)) return;
  const digits = value.replace(/\D/g, "");
  if (!/^[1-9]\d{9,14}$/.test(digits) || /^(.)\1+$/.test(digits)) return;
  if (value.startsWith("+")) return "+" + digits;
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
