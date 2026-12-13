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
    return <main role="alert">Não foi possível verificar esta sala. Reabra o teste dentro da Billion.</main>;
  }
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) {
    return <main className="auth-shell"><div className="auth-card">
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
    return <main className="auth-shell"><div className="auth-card">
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
  return <main style={{ width: "min(1080px, 94%)", margin: "20px auto" }}>
    <header>
      <strong style={{ color: "var(--text-muted)" }}>Billion Insurance Group · Teste interno</strong>
      <h1 style={{ fontSize: "clamp(24px, 4vw, 36px)", margin: "8px 0" }}>Mary · Assistente de IA</h1>
      <p>Com sua autorização, a Mary pode usar gestos e mudanças de postura para ajustar o ritmo e oferecer pausas. Um gesto não indica interesse em comprar. Você pode pedir para parar a análise durante a conversa.</p>
    </header>
    <PresentationRoom tenantId={tenantId} agentId={agentId} agentName="Mary"
      pilotCommand={brain.configured && brain.enabled && video.configured ? pilot?.command ?? null : null}
      reconciledCommand={pilot?.reconciledCommand} />
    <RoomSignOut tenantId={tenantId} agentId={agentId} />
  </main>;
}
