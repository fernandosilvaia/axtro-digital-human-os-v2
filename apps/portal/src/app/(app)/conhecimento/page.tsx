import type { Metadata } from "next";
import "../lists.css";

import { fetchKnowledgeSources, fetchTenantOverview } from "@/lib/portal-data";
import { SITE_NAME } from "@/lib/site";
import { StatusBadge } from "@/components/status-badge";

import { CreateSourceForm } from "./create-source-form";
import { SourceActions } from "./source-actions";

export const metadata: Metadata = { title: `Conhecimento, ${SITE_NAME}` };

const SOURCE_TYPE_LABELS: Record<string, string> = {
  document: "Documento",
  url: "Página web",
  faq: "FAQ",
  catalog: "Catálogo",
};

const CLASSIFICATION_LABELS: Record<string, string> = {
  internal: "Interno",
  confidential: "Confidencial",
  restricted: "Restrito",
  public: "Público",
};

export default async function KnowledgePage() {
  let sources;
  let isAdmin = false;
  try {
    const [sourceRows, overview] = await Promise.all([fetchKnowledgeSources(), fetchTenantOverview()]);
    sources = sourceRows;
    isAdmin = overview.role === "tenant_admin";
  } catch {
    return (
      <div className="error-banner" role="alert">
        Não foi possível carregar as fontes de conhecimento agora. Recarregue a página; se persistir, contate o suporte.
      </div>
    );
  }

  return (
    <>
      <header className="records-heading">
        <div>
          <h1>Base de conhecimento</h1>
          <p>Consulte as fontes da conta e veja quais estão disponíveis para os agentes.</p>
        </div>
        {isAdmin && <a className="btn btn-primary" href="#criar-fonte"><span aria-hidden="true">+</span>Nova fonte</a>}
      </header>

      {sources.length === 0 ? (
        <div className="records-empty">
          <h2>Nenhuma fonte cadastrada</h2>
          <p>{isAdmin
            ? "Comece pelas dúvidas frequentes. Cole as perguntas e respostas aprovadas e confira o status após o cadastro."
            : "Peça a um administrador para cadastrar o primeiro conteúdo aprovado."}</p>
        </div>
      ) : (
        <div className="records">
          <table className="data records-sources" role="table" aria-label="Fontes de conhecimento">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Fonte</th>
                <th role="columnheader" scope="col">Tipo</th>
                <th role="columnheader" scope="col">Classificação</th>
                <th role="columnheader" scope="col">Status</th>
                <th role="columnheader" scope="col">Adicionada em</th>
                {isAdmin && <th role="columnheader" scope="col">Ações</th>}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {sources.map((source) => (
                <tr key={source.id} role="row">
                  <th role="rowheader" scope="row">{source.display_name}</th>
                  <td role="cell"><span aria-hidden="true">Tipo</span>{SOURCE_TYPE_LABELS[source.source_type] ?? source.source_type}</td>
                  <td role="cell">
                    <span aria-hidden="true">Classificação</span>
                    <span className="badge badge-neutral">
                      {CLASSIFICATION_LABELS[source.data_classification] ?? source.data_classification}
                    </span>
                  </td>
                  <td role="cell" className="record-status"><StatusBadge status={source.status} /></td>
                  <td role="cell"><span aria-hidden="true">Adicionada em</span><time dateTime={source.created_at}>{new Date(source.created_at).toLocaleDateString("pt-BR")}</time></td>
                  {isAdmin && (
                    <td role="cell" className="record-actions">
                      <SourceActions sourceId={source.id} sourceName={source.display_name} status={source.status} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <>
          <p className="record-notice">A exclusão individual de fontes está indisponível. Revogar impede o uso do conteúdo e preserva o registro.</p>
          <section id="criar-fonte" tabIndex={-1} className="card record-create" aria-labelledby="nova-fonte">
            <CreateSourceForm />
          </section>
        </>
      )}
    </>
  );
}
