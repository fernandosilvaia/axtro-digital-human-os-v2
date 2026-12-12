import "server-only";

import type { LifeGuestAdmission, PrivateVideoAccess } from "@axtro/contracts-ts";
import {
  createTavusVideoConversationPort, isTrustedTavusConversationUrl, TAVUS_CONVERSATION_ID_PATTERN,
} from "@axtro/provider-tavus";

import {
  beginProviderEffect, commitProviderEffectOrCompensate, compensateCommittedProviderEffect,
  fenceProviderFailure, paidEffectIntentKey, providerCorrelationLabel, releaseProviderEffect,
} from "../paid-effects/index.ts";
import { billionLifePresentation } from "../presentation/life-deck.ts";
import {
  admitPortalChannel, assertPortalProviderDispatchActive, bindPortalProviderChannel,
  type PortalChannelConsentConfirmation,
} from "../runtime/portal-channel-runtime-bridge.ts";
import { logEvent } from "../telemetry.ts";
import { prepareTavusWebhookCallback, registerTranscriptPlaceholder } from "../transcripts/register.ts";

const MAX_SECONDS = 600;

/** ADR-052. Only the successful server-side claim can enter here. A retry never joins an existing room. */
export async function dispatchMaryVideo(
  receipt: LifeGuestAdmission,
  consent: PortalChannelConsentConfirmation,
  personaId: string,
  apiKey: string,
): Promise<PrivateVideoAccess | null> {
  if (process.env.PORTAL_FAKE_PROVIDERS?.trim() === "1" || typeof personaId !== "string"
    || !TAVUS_CONVERSATION_ID_PATTERN.test(personaId)) return null;

  let stage = "admission";
  let correlation: string | null = null;
  try {
    const port = createTavusVideoConversationPort({ apiKey });
    const { greeting, context } = billionLifePresentation();
    const { tenant_id: tenantId, agent_id: agentId, invitation_id: commandId } = receipt;
    const admission = await admitPortalChannel({
      tenantId, agentId, commandId, externalRef: commandId, channel: "tavus_video",
      controlTowerActorId: receipt.sponsor_actor_id,
      lifeGuest: receipt,
      confirmation: consent,
      requestedPurposes: ["recording", "persistent_transcription", "behavioral_analysis", "visual_analysis"],
      disclosure: {
        deliveredBy: "control_tower", proofId: commandId, version: receipt.disclosure_version,
        contentHash: receipt.disclosure_hash, language: "pt-BR", channel: "visual",
      },
    });
    if (admission.outcome !== "admitted") return null;

    stage = "reservation";
    const reservation = await beginProviderEffect({
      tenantId, agentId, provider: "tavus", maxDurationSeconds: MAX_SECONDS,
      idempotencyKey: paidEffectIntentKey(commandId, "tavus:mary-life"), relatedRef: commandId,
    });
    const { reservationId } = reservation;
    if (reservation.outcome !== "reserved" || !reservationId || reservation.state !== "reserved"
      || reservation.customerDeliveryState !== "held" || reservation.maxDurationSeconds !== MAX_SECONDS) return null;
    correlation = reservationId;

    stage = "grant";
    const { grant } = admission;
    const dispatch = await assertPortalProviderDispatchActive({ grant, consumerKind: "tavus" });
    if (dispatch.outcome !== "consumed" || dispatch.code !== "admitted") {
      await releaseProviderEffect(reservationId, "not_dispatched");
      return null;
    }

    // The callback capability is also the single atomic transition to provider_in_flight.
    stage = "callback";
    const { callbackUrl } = await prepareTavusWebhookCallback(reservationId);
    stage = "create";
    let conversation;
    try {
      conversation = await port.createConversation({
        privateRoom: true, personaId, greeting, conversationalContext: context, languages: ["pt"],
        conversationName: providerCorrelationLabel("Mary", reservationId, 120),
        callbackUrl, maxCallDurationSeconds: MAX_SECONDS,
      });
    } catch (error) {
      await fenceProviderFailure(reservationId, error);
      throw error;
    }

    const { conversationId, conversationUrl, meetingToken } = conversation;
    const terminate = () => port.endConversation(conversationId);
    // Only the guest receives a token. Persist neither a query credential nor a malformed room.
    const access: PrivateVideoAccess | null = isTrustedTavusConversationUrl(conversationUrl)
      && conversationUrl.length <= 512 && /^https:\/\/tavus\.daily\.co\/[A-Za-z0-9_-]+$/.test(conversationUrl)
      && typeof meetingToken === "string" && /^[A-Za-z0-9_.-]{16,8192}$/.test(meetingToken)
      && !conversationUrl.includes(meetingToken)
      ? { schema_version: "2.0.0", conversationId, url: conversationUrl, meetingToken } : null;
    stage = "commit";
    // This helper owns cleanup on commit failure. Never terminate twice.
    await commitProviderEffectOrCompensate(
      reservationId, "tavus", conversationId, terminate, access?.url ?? null, commandId,
    );

    let failureCode = "runtime_binding_failed";
    try {
      stage = "binding";
      if (!access) throw new Error("Missing private room access");
      const binding = await bindPortalProviderChannel({
        grant, reservationId, provider: "tavus", providerRef: conversationId, providerUrl: conversationUrl,
      });
      if (binding.outcome !== "bound") throw new Error("Missing channel receipt");
      stage = "history";
      failureCode = "transcript_persistence_failed";
      if (!await registerTranscriptPlaceholder(tenantId, agentId, "video", conversationId)) {
        throw new Error("Missing history receipt");
      }
    } catch (error) {
      await compensateCommittedProviderEffect({
        reservationId, provider: "tavus", providerRef: conversationId, failureCode, terminate,
      });
      throw error;
    }
    logEvent("mary_video_created", { reservation_id: reservationId });
    return access;
  } catch {
    // Neither the callback capability nor a provider error body may leave this module.
    logEvent("mary_video_failed", { stage, reservation_id: correlation });
    return null;
  }
}
