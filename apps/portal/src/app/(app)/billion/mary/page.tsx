import { notFound } from "next/navigation";
import { fetchAgentBrainStatus } from "@/lib/actions/agent-brain";
import { fetchAgentVideoConfigStatus } from "@/lib/actions/agent-video-config";
import { calendarAdmin, readMarySlot } from "@/lib/closers/mary-calendar";
import { maryConfig } from "@/lib/closers/mary-policy";
import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { isPortalPublicOriginConfigured } from "@/lib/public-origin";
import { MaryInvite } from "../../agentes/[id]/testar/mary-invite";

export const metadata = { title: "Mary | Billion Insurance Group", referrer: "no-referrer" as const };

export default async function MaryCalendarPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const slot = readMarySlot(await searchParams);
  const overview = await fetchTenantOverview();
  if (!calendarAdmin(overview, process.env.BILLION_INSURANCE_TENANT_ID)) notFound();
  if (!slot) return <p role="alert">Horário inválido ou vencido. Volte à Agenda do Billion CRM e selecione outra consulta.</p>;

  const config = maryConfig(process.env);
  let ready = false;
  if (config && isPortalPublicOriginConfigured(process.env)) {
    const agent = (await fetchAgents()).find(a => a.id === config.agentId && a.name === "Mary" && a.status === "active");
    if (agent) {
      const [video, brain] = await Promise.all([fetchAgentVideoConfigStatus(agent.id), fetchAgentBrainStatus(agent.id)]);
      ready = video.configured && video.personaId === config.personaId && video.language === "portuguese"
        && video.closerVertical === "life_insurance_qualification" && brain.configured && brain.enabled === true;
    }
  }
  return <div style={{ maxWidth: 740, margin: "0 auto" }}>
    <p>Billion Insurance Group · Seguro de vida</p>
    <h1>Atendimento com a Mary</h1>
    <p>Confira o horário e o cliente na Agenda antes de gerar o link. Se a consulta mudar, revogue o convite antigo aqui.</p>
    <MaryInvite agentId={config?.agentId ?? ""} ready={ready} crmStart={slot.starts_at} />
    <a href="/billion/mary/revisoes">Ver meus pedidos de revisão</a>
    <a href="/demo/mary" target="_blank" rel="noopener noreferrer">Ensaiar sem iniciar uma chamada</a>
  </div>;
}
