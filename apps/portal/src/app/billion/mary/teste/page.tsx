import { fetchAgentBrainStatus } from "@/lib/actions/agent-brain";
import { fetchAgentVideoConfigStatus } from "@/lib/actions/agent-video-config";
import { calendarAdmin } from "@/lib/closers/mary-calendar";
import { maryPilot } from "@/lib/closers/mary-pilot";
import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { PresentationRoom } from "@/app/(app)/agentes/[id]/testar/presentation-room";

export const metadata = { title: "Mary | Billion Insurance Group", referrer: "no-referrer" as const };
export const dynamic = "force-dynamic";

export default async function MaryTest() {
  const overview = await fetchTenantOverview();
  const tenantId = overview.tenant?.id;
  const agentId = process.env.MARY_PILOT_AGENT_ID;
  if (!tenantId || !agentId || !calendarAdmin(overview, process.env.MARY_PILOT_TENANT_ID)) {
    return <main className="auth-shell"><div className="auth-card">
      <h1>Acesso privado</h1><p>O teste da Mary exige o administrador da conta Axtro que recebeu a autorização.</p>
      <a href="/login?mary_test=1">Entrar com outra conta</a>
    </div></main>;
  }
  const agent = (await fetchAgents()).find(item => item.id === agentId);
  const [brain, video] = await Promise.all([fetchAgentBrainStatus(agentId), fetchAgentVideoConfigStatus(agentId)]);
  const pilot = agent && maryPilot({
    tenantId, agentId, role: overview.role, name: agent.name, status: agent.status,
    personaId: video.personaId, replicaId: video.replicaId, vertical: video.closerVertical, language: video.language,
  }, process.env);
  return <main style={{ width: "min(1080px, 92%)", margin: "clamp(20px, 6vh, 56px) auto" }}>
    <header style={{ borderBottom: "1px solid var(--border)", paddingBottom: 18 }}>
      <strong style={{ color: "var(--text-muted)" }}>Billion Insurance Group · Teste interno</strong>
      <h1 style={{ fontSize: "clamp(28px, 5vw, 48px)", margin: "10px 0" }}>Converse com a Mary</h1>
      <p>Entenda Term Life e IUL em português. Tenha o microfone e a câmera prontos antes de começar.</p>
    </header>
    <PresentationRoom tenantId={tenantId} agentId={agentId} agentName="Mary"
      guided={process.env.MARY_GUIDED_LOOKUP_HASH !== undefined} pilotCommand={!pilot?.nativePalId && brain.configured && brain.enabled && video.configured ? pilot?.command ?? null : null}
      reconciledCommand={pilot?.reconciledCommand} />
    <p style={{ color: "var(--text-muted)", marginTop: 20 }}>Uma tentativa por autorização. Para conhecer a apresentação sem usar créditos, <a href="/demo/mary">abra a simulação</a>.</p>
  </main>;
}
