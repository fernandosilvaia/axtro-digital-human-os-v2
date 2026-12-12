import type { Metadata } from "next";
import "../lists.css";

import { fetchAgents, fetchTenantOverview } from "@/lib/portal-data";
import { SITE_NAME } from "@/lib/site";
import { StatusBadge } from "@/components/status-badge";

import { AgentStatusToggle } from "./agent-status-toggle";
import { AgentDeletionUnavailable } from "./agent-delete-button";
import { CreateAgentForm } from "./create-agent-form";

export const metadata: Metadata = { title: `Agentes, ${SITE_NAME}` };

const ROLE_TYPE_LABELS: Record<string, string> = {
  sales: "Closer de vendas",
  sales_closer: "Closer de vendas",
  presenter: "Apresentador",
};

export default async function AgentsPage() {
  let agents;
  let isAdmin = false;
  try {
    const [agentRows, overview] = await Promise.all([fetchAgents(), fetchTenantOverview()]);
    agents = agentRows;
    isAdmin = overview.role === "tenant_admin";
  } catch {
    return (
      <div className="error-banner" role="alert">
        Não foi possível carregar seus agentes agora. Recarregue a página; se persistir, contate o suporte.
      </div>
    );
  }

  return (
    <>
      <header className="records-heading">
        <div>
          <h1>Agentes</h1>
          <p>Teste a conversa e acompanhe quais agentes estão ativos.</p>
        </div>
        {isAdmin && <a className="btn btn-primary" href="#criar-agente"><span aria-hidden="true">+</span>Novo agente</a>}
      </header>

      {agents.length === 0 ? (
        <div className="records-empty">
          <h2>Nenhum agente ainda</h2>
          <p>{isAdmin
            ? "Escolha um nome para o primeiro rascunho. Você decide quando ativá-lo."
            : "Peça a um administrador para criar o primeiro agente da conta."}</p>
        </div>
      ) : (
        <div className="records">
          <table className="data records-agents" role="table" aria-label="Agentes da conta">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Nome</th>
                <th role="columnheader" scope="col">Papel</th>
                <th role="columnheader" scope="col">Status</th>
                <th role="columnheader" scope="col">Criado em</th>
                <th role="columnheader" scope="col">Ações</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {agents.map((agent) => (
                <tr key={agent.id} role="row">
                  <th scope="row" role="rowheader">{agent.name}</th>
                  <td role="cell"><span aria-hidden="true">Papel</span>{ROLE_TYPE_LABELS[agent.role_type] ?? agent.role_type}</td>
                  <td role="cell" className="record-status"><StatusBadge status={agent.status} /></td>
                  <td role="cell"><span aria-hidden="true">Criado em</span><time dateTime={agent.created_at}>{new Date(agent.created_at).toLocaleDateString("pt-BR")}</time></td>
                  <td role="cell" className="record-actions">
                    <div className="agent-controls" role="group" aria-label={`Ações de ${agent.name}`}>
                      <a className="btn btn-ghost" href={`/agentes/${agent.id}/testar`} aria-label={`Testar ${agent.name}`}>Testar</a>
                      {isAdmin && <AgentStatusToggle agentId={agent.id} status={agent.status} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <>
          <div className="record-notice"><AgentDeletionUnavailable /></div>
          <section id="criar-agente" tabIndex={-1} className="card record-create" aria-labelledby="novo-agente">
            <CreateAgentForm />
          </section>
        </>
      )}
    </>
  );
}
