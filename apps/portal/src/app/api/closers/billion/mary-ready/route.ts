import { configuredOpenRouterGenerationModel } from "@/lib/ai-budget/reservations";
import { paidEffectIntentKey } from "@/lib/paid-effects";
import { isRateLimited } from "@/lib/rate-limit";
import { createServiceRoleClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

// The CRM can discover the embedded entry, never receive a grant or identify a user.
// Do not call paid providers or forward any request fields from this public probe.
export async function HEAD() {
  const { MARY_PILOT_AGENT_ID: agent, MARY_PILOT_TENANT_ID: tenant, MARY_PILOT_PERSONA_ID: persona,
    MARY_PILOT_COMMAND_ID: command } = process.env;
  const guided = process.env.MARY_GUIDED_LOOKUP_HASH;
  const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };
  const unavailable = () => new Response(null, { status: 503, headers });
  if (isRateLimited("mary:frame:readiness", 60_000, 60)
      || !agent || !tenant || !persona || !command
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(command)
      || process.env.MARY_PILOT_ENABLED !== "true" || process.env.PORTAL_RUNTIME_BRIDGE_ENABLED !== "true"
      || agent === process.env.MARY_VIDEO_AGENT_ID || persona === process.env.MARY_VIDEO_PERSONA_ID
      || command === process.env.MARY_PILOT_RECONCILED_COMMAND_ID
      || process.env.PORTAL_PUBLIC_URL !== "https://closer.axtroai.com" || process.env.PORTAL_FAKE_PROVIDERS?.trim() === "1"
      || (guided === undefined ? !process.env.OPENROUTER_API_KEY?.trim() : !/^[a-f0-9]{64}$/.test(guided)) || !process.env.TAVUS_API_KEY?.trim()) return unavailable();
  try {
    if (!guided) configuredOpenRouterGenerationModel();
    const client = createServiceRoleClient();
    const pal = process.env.MARY_NATIVE_PAL_ID;
    const native = process.env.MARY_NATIVE_COMMAND_ID;
    if (pal !== undefined || native !== undefined) {
      if (!guided || !pal || !/^p[a-f0-9]{11}$/.test(pal) || pal === persona
          || !native || native === command || native === process.env.MARY_PILOT_RECONCILED_COMMAND_ID
          || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(native)) return unavailable();
      const result = await client.rpc("portal_mary_native_status_service", {
        p_tenant_id: tenant, p_agent_id: agent, p_pal_id: pal,
        p_idempotency_key: paidEffectIntentKey(native, "tavus:presentation"),
      }).abortSignal(AbortSignal.timeout(1800));
      if (result.error || !["ready","used"].includes(result.data)) return unavailable();
      return new Response(null, {status: 204, headers: {...headers, "x-mary-room":"billion-v1"}});
    }
    const intent = paidEffectIntentKey(command,"tavus:presentation");
    const { data, error } = await client.rpc(guided ? "portal_mary_guided_ready_service" : "portal_mary_generation_ready_service", {
      ...(guided ? {p_idempotency_key:intent,p_persona_id:persona,p_lookup_hash:guided} : {}),
      p_tenant_id: tenant, p_agent_id: agent,
    }).abortSignal(AbortSignal.timeout(1800));
    // A page reload after dispatch must still allow the owner to reach the
    // stop controls. This is only frame availability, never a second grant.
    const used = guided && error === null && data === false
      ? await client.rpc("portal_mary_used_mode_service", {
          p_tenant_id: tenant, p_agent_id: agent, p_idempotency_key: intent,
        }).abortSignal(AbortSignal.timeout(750)) : null;
    if ((data === true && error === null) || (used?.error === null && used.data === "guided")) {
      return new Response(null, {status: 204, headers: {...headers, "x-mary-room":"billion-v1"}});
    }
  } catch {
    // Absence, timeout and provider configuration drift have the same public result.
  }
  return unavailable();
}
