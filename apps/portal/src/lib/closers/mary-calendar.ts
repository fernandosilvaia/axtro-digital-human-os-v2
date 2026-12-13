import type { MaryCalendarSlot } from "@axtro/contracts-ts";

export const MARY_CALENDAR_PATH = "/billion/mary";

export function calendarTime(value: unknown, now = Date.now()): string | null {
  if (typeof value !== "string" || value.length !== 24) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms <= now || ms - now > 30 * 86400000 || new Date(ms).toISOString() !== value) return null;
  return value;
}

export function readMarySlot(params: Record<string, unknown>, now = Date.now()): MaryCalendarSlot | null {
  const starts_at = calendarTime(params.starts_at, now);
  if (!starts_at || params.schema_version !== "2.0.0" || Object.keys(params).length !== 2) return null;
  return { schema_version: "2.0.0", starts_at };
}

// No user-defined redirect target. The only value carried across login is a canonical UTC instant.
export function calendarReturn(value: unknown, now = Date.now()) {
  const time = calendarTime(value, now);
  return time ? MARY_CALENDAR_PATH + "?schema_version=2.0.0&starts_at=" + encodeURIComponent(time) : "/dashboard";
}

export function calendarAdmin(overview: { provisioned: boolean; role?: string; tenant?: { id: string } }, expected?: string) {
  return !!expected && overview.provisioned === true && overview.role === "tenant_admin" && overview.tenant?.id === expected;
}

export const MARY_TEST_PATH = "/billion/mary/teste";

export function maryLoginReturn(test: unknown, slot: unknown) {
  return test === "1" && slot === null ? MARY_TEST_PATH : calendarReturn(slot);
}
