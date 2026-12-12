"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";

import {
  setKnowledgeSourceStatus,
  updateKnowledgeSourceContent,
  type ResourceActionState,
} from "@/lib/actions/resources";

import { useKnowledgeContent } from "./content-input";

const initialState: ResourceActionState = { error: null, done: false };

interface SourceActionsProps {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly status: string;
}

export function SourceActions({ sourceId, sourceName, status }: SourceActionsProps) {
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const content = useKnowledgeContent();
  const [updateState, updateAction, updatePending] = useActionState(async (previous: ResourceActionState, form: FormData) => {
    const result = await updateKnowledgeSourceContent(previous, form);
    if (result.done) content.clear();
    return result;
  }, initialState);
  const [showUpdate, setShowUpdate] = useState(false);

  const busy = pending || updatePending;
  const canEdit = ["pending", "active", "stale"].includes(status);
  const canDisable = status === "active" || status === "stale";
  const canActivate = status === "disabled" || status === "stale";

  const changeStatus = (next: "active" | "disabled") => {
    setStatusError(null);
    startTransition(async () => {
      const result = await setKnowledgeSourceStatus(sourceId, next);
      if (result.error) setStatusError(result.error);
      else {
        setShowUpdate(false);
        content.clear();
        router.refresh();
      }
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {canDisable && (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => changeStatus("disabled")}
            aria-label={`Revogar a fonte ${sourceName}`}
          >
            {pending ? "..." : "Revogar"}
          </button>
        )}
        {canActivate && (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => changeStatus("active")}
            aria-label={`Reativar a fonte ${sourceName}`}
          >
            {pending ? "..." : "Reativar"}
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => setShowUpdate((current) => !current)}
            aria-expanded={showUpdate}
            aria-label={`Atualizar o conteúdo da fonte ${sourceName}`}
          >
            {showUpdate ? "Fechar" : "Atualizar conteúdo"}
          </button>
        )}
      </div>
      {statusError && <p className="form-error" role="alert" style={{ margin: 0, fontSize: "0.76rem" }}>{statusError}</p>}
      {canEdit && showUpdate && (
        <form action={updateAction} style={{ width: "100%", minWidth: 260 }}>
          <input type="hidden" name="source_id" value={sourceId} />
          <textarea
            name="content"
            rows={4}
            required
            readOnly={busy}
            {...content.field}
            aria-label={`Novo conteúdo de ${sourceName}`}
            placeholder="Cole o novo conteúdo, substitui a versão anterior por completo."
            style={{ width: "100%", resize: "vertical", fontSize: "0.78rem", lineHeight: 1.45 }}
          />
          {content.hint}
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
            <button type="submit" className="btn btn-primary btn-small" disabled={busy || content.invalid || content.empty}>
              {updatePending ? "Reingerindo..." : "Reingerir"}
            </button>
            {updateState.done && !updateState.error && !busy && content.empty && (
              <span className="saved-flag" role="status">✓ Conteúdo atualizado.</span>
            )}
          </div>
          {updateState.error && (
            <p className="form-error" role="alert" style={{ margin: "6px 0 0", fontSize: "0.76rem" }}>{updateState.error}</p>
          )}
        </form>
      )}
    </div>
  );
}
