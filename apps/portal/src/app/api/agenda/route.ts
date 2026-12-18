import { randomUUID } from "node:crypto";
import { hours, preferredDates, validSlots, workingDay } from "../../contato/contract";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { rateLimitClientIp } from "@/lib/auth-request-origin";
import { isRateLimited } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Request-Id": randomUUID() };
  const fail = (status: number) => new Response(null, { status, headers });
  const query = new URL(request.url).searchParams;
  const day = query.get("date") ?? "";
  const { min, max } = preferredDates(new Date());
  if (query.size !== 1 || day < min || day > max || !workingDay(day)) return fail(400);
  const ip = rateLimitClientIp(request.headers.get("x-forwarded-for"), request.headers.get("x-real-ip"));
  if (isRateLimited("desk:" + ip, 60000, 60) || isRateLimited("desk:all", 60000, 600)) return fail(429);
  if (process.env.PORTAL_FAKE_PROVIDERS === "1") {
    return new URL(request.url).hostname === "localhost" ? Response.json(hours, { headers }) : fail(503);
  }
  if (!process.env.RESEND_API_KEY?.trim()) return fail(503);
  try {
    const { data, error } = await createServiceRoleClient().rpc("portal_closer_schedule_service", { p_day: day })
      .abortSignal(AbortSignal.timeout(4000));
    return !error && validSlots(data) ? Response.json(data, { headers }) : fail(503);
  } catch { return fail(503); }
}
