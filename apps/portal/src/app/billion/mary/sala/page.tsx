import { createHash } from "node:crypto";
import { paidEffectIntentKey } from "@/lib/paid-effects";
import { createServiceRoleClient } from "@/lib/supabase/service";
import { headers } from "next/headers";
import { PresentationRoom } from "@/app/(app)/agentes/[id]/testar/presentation-room";
import { LoginForm } from "@/app/login/login-form";
import { fetchAgentBrainStatus } from "@/lib/actions/agent-brain";
import { fetchAgentVideoConfigStatus } from "@/lib/actions/agent-video-config";
import { calendarAdmin } from "@/lib/closers/mary-calendar";
import { MARY_FRAME_HEADER } from "@/lib/closers/mary-frame";
import { maryPilot } from "@/lib/closers/mary-pilot";
import { fetchAgents, type TenantOverview } from "@/lib/portal-data";
import { createClient } from "@/lib/supabase/server";
import { RoomSignOut } from "./room-sign-out";

export const metadata = { title: "Sala da Mary | Billion Insurance Group", referrer: "no-referrer" as const };
export const dynamic = "force-dynamic";

export default async function MaryRoom() {
  if ((await headers()).get(MARY_FRAME_HEADER) !== "1") {
    return <main className="billion-room" role="alert">Não foi possível verificar esta sala. Reabra o teste dentro da Billion.</main>;
  }
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) {
    return <main className="billion-room auth-shell"><div className="auth-card">
      <div className="billion-brand">Billion Insurance Group</div>
      <h1>Entrar na sala da Mary</h1>
      <p className="subtitle">Use a conta de administrador da Axtro autorizada para este teste. Entrar não inicia a chamada.</p>
      <LoginForm />
      <p className="auth-switch">Se esta tela voltar após o login, verifique se o navegador permite o armazenamento da sessão nesta sala.</p>
    </div></main>;
  }

  // This read must not provision a new workspace for a visitor.
  const { data, error } = await client.rpc("portal_tenant_overview");
  const overview = data as TenantOverview | null;
  const tenantId = overview?.tenant?.id;
  const agentId = process.env.MARY_PILOT_AGENT_ID;
  if (error || !overview || !tenantId || !agentId || !calendarAdmin(overview, process.env.MARY_PILOT_TENANT_ID)) {
    return <main className="billion-room auth-shell"><div className="auth-card">
      <div className="billion-brand">Billion Insurance Group</div>
      <h1>Sala privada</h1>
      <p className="subtitle">Não foi possível confirmar o acesso de administrador da conta Axtro autorizada para este teste.</p>
      <RoomSignOut />
    </div></main>;
  }

  const [agents, brain, video] = await Promise.all([
    fetchAgents(), fetchAgentBrainStatus(agentId), fetchAgentVideoConfigStatus(agentId),
  ]);
  const agent = agents.find(item => item.id === agentId);
  const pilot = agent && maryPilot({
    tenantId, agentId, role: overview.role, name: agent.name, status: agent.status,
    personaId: video.personaId, replicaId: video.replicaId, vertical: video.closerVertical, language: video.language,
  }, process.env);
  let recovery = false;
  let absentCommand: string | undefined;
  const native = pilot?.nativePalId;
  const guided = !native && process.env.MARY_GUIDED_LOOKUP_HASH !== undefined;
  // This operator attestation is pinned only after the specific 402 has an
  // absence receipt and a revoked webhook. A used permit alone proves neither.
  const nativeReceipt = process.env.MARY_NATIVE_ABSENT_402_INTENT_HASH;
  if (native && pilot?.command) {
    try {
      const intent = paidEffectIntentKey(pilot.command, "tavus:presentation");
      const result = await createServiceRoleClient().rpc("portal_mary_native_status_service", {
        p_tenant_id: tenantId, p_agent_id: agentId, p_pal_id: native,
        p_idempotency_key: intent,
      }).abortSignal(AbortSignal.timeout(2500));
      recovery = result.error !== null || result.data !== "ready";
      if (result.error === null && result.data === "used" && nativeReceipt ===
          createHash("sha256").update([tenantId,agentId,intent].join(":")).digest("hex")) {
        absentCommand = pilot.command;
      }
    } catch { recovery = true; }
  } else if (guided && pilot?.command) {
    try {
      const intent = paidEffectIntentKey(pilot.command,"tavus:presentation");
      const {data,error} = await createServiceRoleClient().rpc("portal_mary_used_mode_service", {
        p_tenant_id:tenantId,p_agent_id:agentId,p_idempotency_key:intent,
      }).abortSignal(AbortSignal.timeout(1200));
      recovery = error !== null || data !== null;
      // The operator pins this digest only after verifying the absence receipt.
      // A used permit by itself says nothing about a live room.
      if (error === null && data === "guided" && process.env.MARY_ABSENT_402_INTENT_HASH ===
          createHash("sha256").update([tenantId,agentId,intent].join(":")).digest("hex")) {
        absentCommand = pilot.command;
      }
    } catch { recovery = true; }
  }
  return <main className="billion-room">
    <header className="billion-heading">
      <div>
        <div className="billion-brand">Billion Insurance Group</div>
        <h1>Mary <span>Representante virtual com IA</span></h1>
      </div>
      <span className="billion-tag">Teste interno · Até 2 min</span>
    </header>
    {!recovery && (native
      ? <p>Converse em português, inglês ou espanhol. Experimente perguntar como proteger a renda da família e depois peça uma comparação entre Term Life e IUL. Os slides são manuais.</p>
      : guided
      ? <p>Peça à Mary para comparar Term Life e IUL. Neste teste, ela segue um roteiro em português e não interpreta gestos.</p>
      : <p>Com sua autorização, a Mary pode usar gestos e mudanças de postura para ajustar o ritmo e oferecer pausas. Um gesto não indica interesse em comprar. Você pode pedir para parar a análise durante a conversa.</p>)}
    <PresentationRoom tenantId={tenantId} agentId={agentId} agentName="Mary"
      native={!!native} guided={guided} pilotCommand={!recovery && brain.configured && brain.enabled && video.configured ? pilot?.command ?? null : null}
      absentCommand={absentCommand} reconciledCommand={pilot?.reconciledCommand} />
    <RoomSignOut tenantId={tenantId} agentId={agentId} />
  </main>;
}
