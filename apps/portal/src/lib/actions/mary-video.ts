"use server";

import { createHash, randomBytes } from "node:crypto";
import type { LifeGuestAdmission, PrivateVideoAccess } from "@axtro/contracts-ts";
import { createUuidV7, isUuidV7, sha256Canonical } from "@axtro/domain";
import { createTavusVideoConversationPort, TAVUS_CONVERSATION_ID_PATTERN } from "@axtro/provider-tavus";

import { dispatchMaryVideo } from "../closers/mary-dispatch.ts";
import { MARY_DISCLOSURE, maryConfig } from "../closers/mary-policy.ts";
import { markCleanupPending } from "../paid-effects/index.ts";
import { portalPublicOrigin } from "../public-origin.ts";
import { isRateLimited } from "../rate-limit.ts";
import type { PortalChannelConsentConfirmation } from "../runtime/portal-channel-runtime-bridge.ts";
import { createClient } from "../supabase/server.ts";
import { createServiceRoleClient } from "../supabase/service.ts";
import { logEvent } from "../telemetry.ts";

const MINUTE = 60_000;
const MAX_ADVANCE = 30 * 24 * 60 * MINUTE;
const PURPOSES = ["disclosure", "essentialProcessing", "recording", "transcription", "behavioralAnalysis", "visualAnalysis"] as const;

function validKey(key: unknown): key is string {
  return typeof key === "string" && /^[0-9a-f]{64}$/.test(key);
}

function digest(kind: "join" | "stop", key: string): string {
  return createHash("sha256").update(`mary:${kind}:${key}`).digest("hex");
}

function exactFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every((name) => Object.hasOwn(value, name));
}

// The membership check is repeated by both user-scoped RPCs under lock.
async function adminClient(expectedTenant?: string) {
  const user = await createClient();
  const { data, error } = await user.rpc("portal_tenant_overview");
  if (error || data?.provisioned !== true || data.role !== "tenant_admin"
    || !isUuidV7(data.tenant?.id) || (expectedTenant && data.tenant.id !== expectedTenant)) return null;
  return user;
}

export async function issueMaryInvite(agentId: string, startsAt: string): Promise<{ id: string; url: string } | null> {
  try {
    const config = maryConfig(process.env);
    if (!config || agentId !== config.agentId || typeof startsAt !== "string" || startsAt.length !== 24) return null;
    const date = new Date(startsAt);
    const delay = date.getTime() - Date.now();
    if (!Number.isFinite(delay) || delay <= 0 || delay > MAX_ADVANCE || date.toISOString() !== startsAt) return null;
    const user = await adminClient(config.tenantId);
    if (!user || isRateLimited("mary:issue", MINUTE, 20)) return null;
    const origin = portalPublicOrigin();
    const token = randomBytes(32).toString("hex");
    const id = createUuidV7();
    const { data, error } = await user.rpc("mary_issue_invitation", {
      p_id: id, p_agent_id: agentId, p_token_hash: digest("join", token), p_starts_at: startsAt,
    });
    if (error || data !== true) return null;
    return { id, url: `${origin}/atendimento/mary#${token}` };
  } catch {
    return null;
  }
}

export async function revokeMaryInvite(id: string): Promise<boolean> {
  if (!isUuidV7(id)) return false;
  try {
    const user = await adminClient();
    if (!user) return false;
    const { data, error } = await user.rpc("mary_revoke_invitation", { p_id: id });
    return !error && data === true;
  } catch {
    return false;
  }
}

function matchesClaim(
  value: unknown, tenantId: string, agentId: string, disclosureHash: string,
): value is LifeGuestAdmission {
  return exactFields(value, [
    "schema_version", "invitation_id", "tenant_id", "agent_id", "sponsor_actor_id",
    "disclosure_version", "disclosure_hash", "accepted_at",
  ]) && value.schema_version === "2.0.0" && value.tenant_id === tenantId && value.agent_id === agentId
    && isUuidV7(value.invitation_id) && isUuidV7(value.sponsor_actor_id)
    && value.disclosure_version === MARY_DISCLOSURE.version && value.disclosure_hash === disclosureHash
    && typeof value.accepted_at === "string"
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value.accepted_at)
    && Math.abs(Date.parse(value.accepted_at) - Date.now()) <= MINUTE;
}

export async function joinMaryVideo(
  token: string, stopKey: string, consent: PortalChannelConsentConfirmation, displayedDisclosureHash: string,
): Promise<PrivateVideoAccess | null> {
  try {
    const config = maryConfig(process.env);
    if (!config || !validKey(token) || !validKey(stopKey) || token === stopKey
      || !exactFields(consent, PURPOSES) || !PURPOSES.every((purpose) => consent[purpose] === true)) return null;

    const disclosureHash = sha256Canonical(MARY_DISCLOSURE);
    if (displayedDisclosureHash !== disclosureHash) return null;
    const tokenHash = digest("join", token);
    if (isRateLimited("mary:join", MINUTE, 120) || isRateLimited("mary:join:" + tokenHash, MINUTE, 6)) return null;
    // The callback also needs an approved origin. Check before claiming the single-use invitation.
    portalPublicOrigin();
    const { data, error } = await createServiceRoleClient().rpc("mary_claim_invitation_service", {
      p_token_hash: tokenHash, p_stop_hash: digest("stop", stopKey), p_disclosure_hash: disclosureHash,
      p_expected_tenant: config.tenantId, p_expected_agent: config.agentId, p_expected_persona: config.personaId,
    });
    if (error || !matchesClaim(data, config.tenantId, config.agentId, disclosureHash)) return null;
    return await dispatchMaryVideo(data, consent, config.personaId, config.apiKey);
  } catch {
    return null;
  }
}

// Disabling new invitations must not prevent a guest from ending an existing call.
export async function stopMaryVideo(stopKey: string): Promise<boolean> {
  if (!validKey(stopKey) || process.env.PORTAL_FAKE_PROVIDERS?.trim() === "1") return false;
  try {
    const stopHash = digest("stop", stopKey);
    if (isRateLimited("mary:stop", MINUTE, 240) || isRateLimited("mary:stop:" + stopHash, MINUTE, 12)) return false;
    // Validate provider configuration before leasing the stop capability.
    const port = createTavusVideoConversationPort({ apiKey: process.env.TAVUS_API_KEY ?? "" });
    const service = createServiceRoleClient();
    const { data, error } = await service.rpc("mary_stop_invitation_service", { p_stop_hash: stopHash });
    if (error || !exactFields(data, ["invitation_id", "tenant_id", "agent_id", "provider_ref", "reservation_id"])
      || !isUuidV7(data.invitation_id) || !isUuidV7(data.tenant_id) || !isUuidV7(data.agent_id)
      || !isUuidV7(data.reservation_id) || typeof data.provider_ref !== "string"
      || !TAVUS_CONVERSATION_ID_PATTERN.test(data.provider_ref)) return false;
    try {
      await port.endConversation(data.provider_ref);
    } catch {
      logEvent("mary_video_stop_unknown", { reservation_id: data.reservation_id });
      await markCleanupPending(data.reservation_id, data.provider_ref, "mary_video_stop_unknown");
      return false;
    }
    // A lost acknowledgement leaves the lease retryable. The provider has already accepted the stop.
    const confirmation = await service.rpc("mary_stopped_invitation_service", {
      p_stop_hash: stopHash, p_reservation_id: data.reservation_id,
    });
    return !confirmation.error && confirmation.data === true;
  } catch {
    return false;
  }
}

export async function requestMaryReview(stopKey: string, confirmed: boolean): Promise<string | null> {
  try {
    const config = maryConfig(process.env);
    if (!config || confirmed !== true || !validKey(stopKey)) return null;
    const hash = digest("stop", stopKey);
    if (isRateLimited("mary:review", MINUTE, 120) || isRateLimited("mary:review:" + hash, MINUTE, 6)) return null;
    const { data, error } = await createServiceRoleClient().rpc("mary_request_review_service", {
      p_stop_hash: hash, p_tenant: config.tenantId, p_agent: config.agentId, p_execution: createUuidV7(),
    });
    // A retry returns the original execution. Only expose its invitation reference.
    if (error || data?.schema_version !== "2.0.0" || data.tenant_id !== config.tenantId
      || !isUuidV7(data.intent_id) || !isUuidV7(data.execution_id)
      || data.provider_id !== "mary-licensed-review" || data.status !== "succeeded" || data.attempt !== 1
      || data.result_json !== '{"requested":true}' || data.error !== null
      || data.effect_hash !== createHash("sha256").update("mary-review:v1:" + data.intent_id).digest("hex")
      || typeof data.started_at !== "string" || typeof data.completed_at !== "string"
      || !(Date.parse(data.completed_at) >= Date.parse(data.started_at))) return null;
    return data.intent_id;
  } catch { return null; }
}
