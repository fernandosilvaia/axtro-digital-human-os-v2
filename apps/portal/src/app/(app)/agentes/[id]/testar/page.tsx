import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { fetchAgentBrainStatus } from "@/lib/actions/agent-brain";
import { fetchAgentVideoConfigStatus } from "@/lib/actions/agent-video-config";
import { fakeProvidersEnabled } from "@/lib/knowledge";
import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { portalPublicOrigin } from "@/lib/public-origin";
import { SITE_NAME } from "@/lib/site";
import { StatusBadge } from "@/components/status-badge";

import { ClosingProposal } from "./closing-proposal";
import { CustomBrain } from "./custom-brain";
import { ExternalMeeting } from "./external-meeting";
import { MeetingSessions } from "./meeting-sessions";
import { PresentationRoom } from "./presentation-room";
import { MaryInvite } from "./mary-invite";
import { maryPilot } from "@/lib/closers/mary-pilot";
import { maryConfig } from "@/lib/closers/mary-policy";
import { LifeRehearsal } from "./life-rehearsal";
import { PreviewChat } from "./preview-chat";
import { VideoCall } from "./video-call";
import { VideoConfig } from "./video-config";

export const metadata: Metadata = { title: `Testar agente, ${SITE_NAME}` };

export default async function AgentPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Falha transitória da RPC não pode virar a tela de erro genérica do Next
  // (mesmo padrão de banner das páginas irmãs; auditoria 2026-08-02).
  let agents;
  let overview;
  try {
    [agents, overview] = await Promise.all([fetchAgents(), fetchTenantOverview()]);
  } catch {
    return (
      <div className="error-banner" role="alert">
        Não foi possível carregar o agente agora. Recarregue a página; se persistir, contate o suporte.
      </div>
    );
  }
  const agent = agents.find((candidate) => candidate.id === id);
  if (!agent) notFound();
  // Fuso da CONTA pro agendamento/painel de reuniões: "15:00" tem que ser
  // 15:00 no relógio do dono da conta (auditoria 2026-08-02).
  if (!overview.tenant?.id) {
    return <div className="error-banner" role="alert">Não foi possível confirmar a conta desta sessão. Recarregue a página antes de iniciar uma chamada.</div>;
  }
  const tenantId = overview.tenant.id;
  // Fake mode simulates the deck, but a regular video call still uses Tavus
  // if configured. Never label the latter as a simulation.
  const simulatedDeck = fakeProvidersEnabled();
  const providerConfigured = Boolean(process.env.TAVUS_API_KEY?.trim());
  const timeZone = overview.tenant?.default_timezone ?? "America/New_York";
  // Status do cerebro e a URL que a persona precisa chamar. `fetchAgentBrainStatus`
  // ja degrada para "nao configurado" em qualquer falha, entao nunca derruba a pagina.
  const brainStatus = await fetchAgentBrainStatus(agent.id);
  const videoConfigStatus = await fetchAgentVideoConfigStatus(agent.id);
  const life = videoConfigStatus.closerVertical === "life_insurance_qualification";
  const mary = agent.name.trim().toLowerCase() === "mary";
  const config = maryConfig(process.env);
  const inviteReady = config !== null && config.agentId === agent.id && config.tenantId === tenantId
    && config.personaId === videoConfigStatus.personaId && videoConfigStatus.language === "portuguese"
    && agent.name === "Mary" && agent.status === "active" && life && brainStatus.enabled === true;
  const pilot = maryPilot({
    tenantId, agentId: agent.id, role: overview.role, name: agent.name, status: agent.status,
    personaId: videoConfigStatus.personaId, replicaId: videoConfigStatus.replicaId,
    language: videoConfigStatus.language, vertical: videoConfigStatus.closerVertical,
  }, process.env);
  const pilotCommand = pilot && !pilot.nativePalId && brainStatus.enabled && brainStatus.configured ? pilot.command : null;
  const insurance = life || videoConfigStatus.closerVertical === "life_insurance_recruitment";
  const hasVideoProvider = providerConfigured && (!insurance ||
    (!simulatedDeck && Boolean(videoConfigStatus.personaId) && brainStatus.enabled === true));
  const estimateLanguage = videoConfigStatus.language === "english" || videoConfigStatus.language === "spanish"
    ? videoConfigStatus.language
    : "portuguese";
  // Base URL, nao o endpoint completo: a Tavus acrescenta /chat/completions
  // sozinha ("Do not include route extensions in the base_url", docs da
  // Tavus). Mostrar o endpoint completo levava o operador a configurar
  // .../chat/completions/chat/completions, que responde 404.
  let brainUrl: string;
  try {
    brainUrl = `${portalPublicOrigin()}/api/brain/${agent.id}`;
  } catch {
    // Origem publica mal configurada: mostrar um caminho relativo e melhor que
    // esconder a secao, porque o operador ainda consegue montar a URL.
    brainUrl = `/api/brain/${agent.id}`;
  }

  return (
    <>
      <header style={{ marginBottom: 18 }}>
        <p style={{ margin: "0 0 6px", fontSize: "0.82rem" }}>
          <a href="/agentes" style={{ color: "var(--accent)" }}>← Agentes</a>
        </p>
        <h1 style={{ fontSize: "1.4rem", display: "flex", alignItems: "center", gap: 10 }}>
          Testar {agent.name} <StatusBadge status={agent.status} />
        </h1>
        <p style={{ color: "var(--text-muted)", margin: "4px 0 0", fontSize: "0.9rem" }}>
          {pilot ? "Piloto interno da Billion Insurance Group. Não convide clientes." : <>
          {hasVideoProvider
            ? "A conversa em vídeo usa um serviço real e pode gerar custos e ações comerciais."
            : "A conversa em vídeo está indisponível neste ambiente."}{" "}
          {simulatedDeck
            ? "A apresentação é simulada, sem chamada real."
            : hasVideoProvider
              ? "A apresentação também pode abrir uma chamada real."
              : "A apresentação também está indisponível."}{" "}
          </>}
          A IA deve se identificar no início da conversa. A entrada em reuniões externas está indisponível.
        </p>
      </header>
      {pilot && <section id="video" className="test-group" aria-label="Chamada privada da Mary">
        <PresentationRoom tenantId={tenantId} agentId={agent.id} agentName={agent.name} guided={process.env.MARY_GUIDED_LOOKUP_HASH !== undefined} pilotCommand={pilotCommand} reconciledCommand={pilot.reconciledCommand} />
      </section>}
      {!pilot && mary && overview.role === "tenant_admin" && <MaryInvite agentId={agent.id} ready={inviteReady} />}
      {!pilot && (life || simulatedDeck) && (
        <LifeRehearsal initialLanguage={estimateLanguage} agentName={life ? agent.name : "Mary"} tenantName={overview.tenant.legal_name} />
      )}
      <nav className="test-navigation" aria-label="Seções de teste">
        <a href="#video">Vídeo e apresentação</a><a href="#perfil">Persona e treinamento</a>
        <a href="#reunioes">Reuniões</a><a href="#texto">Conversa por texto</a>
      </nav>
      {!pilot && <section className="test-group" id="video" aria-label="Testes em vídeo">
        <PresentationRoom tenantId={tenantId} agentId={agent.id} agentName={agent.name} estimateLanguage={estimateLanguage} />
        <VideoCall tenantId={tenantId} agentId={agent.id} agentName={agent.name} estimateLanguage={estimateLanguage} />
      </section>}
      <section className="test-group" id="perfil" aria-label="Perfil do agente">
      <VideoConfig
        agentId={agent.id}
        status={videoConfigStatus}
        isAdmin={overview.role === "tenant_admin"}
      />
      <CustomBrain
        agentId={agent.id}
        agentName={agent.name}
        status={brainStatus}
        isAdmin={overview.role === "tenant_admin"}
        brainUrl={brainUrl}
      />
      </section>
      <section className="test-group" id="reunioes" aria-label="Agenda e reuniões">
      <ExternalMeeting agentId={agent.id} agentName={agent.name} timeZone={timeZone} />
      <MeetingSessions agentId={agent.id} timeZone={timeZone} />
      </section>
      <section className="test-group" id="texto" aria-label="Teste por texto">
      <PreviewChat agentId={agent.id} agentName={agent.name} />
      </section>
      {overview.role === "tenant_admin" && !insurance && (
        simulatedDeck
          ? <ClosingProposal agentId={agent.id} agentName={agent.name} />
          : <p className="workspace-section-lead">O envio de propostas por esta tela está indisponível.</p>
      )}
    </>
  );
}
