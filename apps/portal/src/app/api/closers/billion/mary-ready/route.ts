import { configuredOpenRouterGenerationModel } from "@/lib/ai-budget/reservations";
import { isRateLimited } from "@/lib/rate-limit";
import { createServiceRoleClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

// The CRM can discover the embedded entry, never receive a grant or identify a user.
// Do not call paid providers or forward any request fields from this public probe.
export async function HEAD() {
  const { MARY_PILOT_AGENT_ID: agent, MARY_PILOT_TENANT_ID: tenant, MARY_PILOT_PERSONA_ID: persona,
    MARY_PILOT_COMMAND_ID: command } = process.env;
  const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };
  const unavailable = () => new Response(null, { status: 503, headers });
  if (isRateLimited("mary:frame:readiness", 60_000, 60)
      || !agent || !tenant || !persona || !command
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(command)
      || process.env.MARY_PILOT_ENABLED !== "true" || process.env.PORTAL_RUNTIME_BRIDGE_ENABLED !== "true"
      || agent === process.env.MARY_VIDEO_AGENT_ID || persona === process.env.MARY_VIDEO_PERSONA_ID
      || command === process.env.MARY_PILOT_RECONCILED_COMMAND_ID
      || process.env.PORTAL_PUBLIC_URL !== "https://closer.axtroai.com" || process.env.PORTAL_FAKE_PROVIDERS?.trim() === "1"
      || !process.env.OPENROUTER_API_KEY?.trim() || !process.env.TAVUS_API_KEY?.trim()) return unavailable();
  try {
    configuredOpenRouterGenerationModel();
    const { data, error } = await createServiceRoleClient().rpc("portal_mary_generation_ready_service", {
      p_tenant_id: tenant, p_agent_id: agent,
    }).abortSignal(AbortSignal.timeout(1800));
    if (data === true && error === null) {
      return new Response(null, {status: 204, headers: {...headers, "x-mary-room":"billion-v1"}});
    }
  } catch {
    // Absence, timeout and provider configuration drift have the same public result.
  }
  return unavailable();
}
