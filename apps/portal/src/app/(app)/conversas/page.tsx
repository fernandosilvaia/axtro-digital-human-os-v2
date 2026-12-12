import type { Metadata } from "next";
import "../lists.css";
import Link from "next/link";

import { formatDateTime } from "@/lib/format-date";
import { fetchConversationTranscripts, fetchTenantOverview } from "@/lib/portal-data";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: `Conversas, ${SITE_NAME}` };

const SURFACE_LABELS: Record<string, string> = {
  chat: "Chat de teste",
  video: "Vídeo",
  meeting: "Reunião externa",
};

export default async function ConversationsPage() {
  let transcripts;
  try {
    transcripts = await fetchConversationTranscripts();
  } catch {
    return (
      <div className="error-banner" role="alert">
        Não foi possível carregar o histórico de conversas agora. Recarregue a página; se persistir, contate o suporte.
      </div>
    );
  }
  const overview = await fetchTenantOverview().catch(() => null);
  const timeZone = overview?.tenant?.default_timezone || "America/Sao_Paulo";

  return (
    <>
      <header className="records-heading">
        <div>
          <h1>Conversas</h1>
          <p>Revise os registros recentes de chat, vídeo e reuniões externas.</p>
        </div>
      </header>

      {transcripts.length === 0 ? (
        <div className="records-empty">
          <svg aria-hidden="true" width="42" height="42" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 5h16a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H14l-7 5v-5a4 4 0 0 1-3-4V9a4 4 0 0 1 4-4Z" />
            <path d="M10 12h12M10 17h7" />
          </svg>
          <h2>Nenhuma conversa registrada ainda</h2>
          <p>Escolha um agente e abra o chat de teste. Quando houver um registro, você poderá revisar as falas aqui.</p>
          <Link href="/agentes" className="btn btn-ghost">Ver agentes <span aria-hidden="true">→</span></Link>
        </div>
      ) : (
        <div className="records">
          <table className="data records-history" role="table" aria-label="Histórico de conversas">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Agente</th>
                <th role="columnheader" scope="col">Tipo</th>
                <th role="columnheader" scope="col">Turnos</th>
                <th role="columnheader" scope="col">Início</th>
                <th role="columnheader" scope="col">Término</th>
                <th role="columnheader" scope="col">Ações</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {transcripts.map((transcript) => (
                <tr key={transcript.id} role="row">
                  <th role="rowheader" scope="row">{transcript.agentName}</th>
                  <td role="cell"><span aria-hidden="true">Tipo</span>{SURFACE_LABELS[transcript.surface] ?? transcript.surface}</td>
                  <td role="cell"><span aria-hidden="true">Turnos</span>{transcript.turnCount}</td>
                  <td role="cell"><span aria-hidden="true">Início</span><time dateTime={transcript.startedAt}>{formatDateTime(transcript.startedAt, timeZone)}</time></td>
                  <td role="cell"><span aria-hidden="true">Término</span>{transcript.endedAt ? <time dateTime={transcript.endedAt}>{formatDateTime(transcript.endedAt, timeZone)}</time> : "Sem registro"}</td>
                  <td role="cell" className="record-actions">
                    <Link href={`/conversas/${transcript.id}`} className="btn btn-ghost" aria-label={`Ver conversa de ${transcript.agentName} em ${formatDateTime(transcript.startedAt, timeZone)}`}>Ver conversa</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
