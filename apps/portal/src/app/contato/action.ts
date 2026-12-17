"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { logEvent } from "../../lib/telemetry";
import type { ContactStatus } from "./contract";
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
  });
  logEvent("portal.contact.request", { correlation_id: randomUUID(), status });
  return status;
}
