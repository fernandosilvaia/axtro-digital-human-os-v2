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
  const hasVideoProvider = Boolean(process.env.TAVUS_API_KEY?.trim());
  const timeZone = overview.tenant?.default_timezone ?? "America/New_York";
  // Status do cerebro e a URL que a persona precisa chamar. `fetchAgentBrainStatus`
  // ja degrada para "nao configurado" em qualquer falha, entao nunca derruba a pagina.
  const brainStatus = await fetchAgentBrainStatus(agent.id);
  const videoConfigStatus = await fetchAgentVideoConfigStatus(agent.id);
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
          {hasVideoProvider
            ? "A conversa em vídeo usa um serviço real e pode gerar custos e ações comerciais."
            : "A conversa em vídeo está indisponível neste ambiente."}{" "}
          {simulatedDeck
            ? "A apresentação é simulada, sem chamada real."
            : hasVideoProvider
              ? "A apresentação também pode abrir uma chamada real."
              : "A apresentação também está indisponível."}{" "}
          A IA deve se identificar no início da conversa. A entrada em reuniões externas está indisponível.
        </p>
      </header>
      {(videoConfigStatus.closerVertical === "life_insurance_qualification" || simulatedDeck) && (
        <LifeRehearsal initialLanguage={estimateLanguage} />
      )}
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
      <ExternalMeeting agentId={agent.id} agentName={agent.name} timeZone={timeZone} />
      <MeetingSessions agentId={agent.id} timeZone={timeZone} />
      <PresentationRoom tenantId={tenantId} agentId={agent.id} agentName={agent.name} estimateLanguage={estimateLanguage} />
      <VideoCall tenantId={tenantId} agentId={agent.id} agentName={agent.name} estimateLanguage={estimateLanguage} />
      <div style={{ height: 16 }} />
      <PreviewChat agentId={agent.id} agentName={agent.name} />
      {overview.role === "tenant_admin" && (
        simulatedDeck
          ? <ClosingProposal agentId={agent.id} agentName={agent.name} />
          : <p className="workspace-section-lead">O envio de propostas por esta tela está indisponível.</p>
      )}
    </>
  );
}
