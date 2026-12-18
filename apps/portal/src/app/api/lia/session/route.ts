import { admit } from "@/lib/lia/server";
import { createServiceRoleClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return admit(request, async consent => {
    const { data, error } = await createServiceRoleClient()
      .rpc("portal_reserve_lia_hero_service", { p_request_id: consent.requestId, p_version: consent.version })
      .abortSignal(AbortSignal.timeout(3500));
    if (error || typeof data !== "boolean") throw new Error("reservation unavailable");
    return data;
  });
}
