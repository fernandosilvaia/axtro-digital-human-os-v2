"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { logEvent } from "../../lib/telemetry";
import type { ContactStatus } from "./contract";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { rateLimitClientIp } from "@/lib/auth-request-origin";
import { isRateLimited } from "@/lib/rate-limit";
import { createDelivery } from "./delivery";

const deliver = createDelivery();

export async function requestContact(_previous: ContactStatus, form: FormData): Promise<ContactStatus> {
  const request = await headers();
  const status = await deliver(form, {
    origin: request.get("origin"),
    site: request.get("sec-fetch-site"),
    key: process.env.RESEND_API_KEY,
    fake: process.env.PORTAL_FAKE_PROVIDERS === "1",
    now: new Date(),
    send: fetch,
    hold: async (day, slot, receipt) => {
      const ip = rateLimitClientIp(request.get("x-forwarded-for"), request.get("x-real-ip"));
      if (isRateLimited("desk:reserve:" + ip, 3600000, 6)) throw new Error("limited");
      const { data, error } = await createServiceRoleClient().rpc("portal_closer_hold_service",
        { p_day: day, p_slot: slot, p_receipt: receipt }).abortSignal(AbortSignal.timeout(4000));
      if (error || typeof data !== "boolean") throw new Error("agenda");
      return data;
    },
    confirm: async receipt => {
      const { data, error } = await createServiceRoleClient().rpc("portal_closer_confirm_service",
        { p_receipt: receipt }).abortSignal(AbortSignal.timeout(4000));
      return !error && data === true;
    },
  });
  logEvent("portal.contact.request", { correlation_id: randomUUID(), status });
  return status;
}
