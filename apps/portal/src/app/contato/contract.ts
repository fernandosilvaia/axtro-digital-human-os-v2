// Private form contract (ADR 065). No arbitrary message, tenant, address for
// delivery, calendar action or billing instruction can come from the browser.
export const plans = ["Essencial", "Comercial", "Equipe", "Sob medida"] as const;
export const fields = ["name", "company", "email", "intent", "plan", "date", "period", "consent", "website"] as const;
export type Field = (typeof fields)[number];
export type ContactStatus = "idle" | "invalid" | "date" | "unavailable" | "accepted";
export const contact = "fernando@axtroai.com";
export const periods = { morning: "Manhã", afternoon: "Tarde" };

export function preferredDates(now: Date) {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const offset = (days: number) => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  return { min: offset(1), max: offset(60) };
}
