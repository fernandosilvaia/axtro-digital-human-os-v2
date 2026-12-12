"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { createKnowledgeSource, type ResourceActionState } from "@/lib/actions/resources";

import { useKnowledgeContent } from "./content-input";

const initialState: ResourceActionState = { error: null, done: false };

const CONTENT_PLACEHOLDER: Record<string, string> = {
  url: "Cole o texto relevante da página. A URL por si só não importa o conteúdo.",
  document: "Cole o conteúdo do documento em texto.",
  faq: "Cole as perguntas e respostas autorizadas.",
};

export function CreateSourceForm() {
  const [sourceType, setSourceType] = useState("document");
  const [name, setName] = useState("");
  const [classification, setClassification] = useState("internal");
  const content = useKnowledgeContent();
  const [state, formAction, pending] = useActionState(async (previous: ResourceActionState, form: FormData) => {
    const result = await createKnowledgeSource(previous, form);
    if (result.done) {
      content.clear();
      setName("");
      setSourceType("document");
      setClassification("internal");
    }
    return result;
  }, initialState);
  const router = useRouter();

  // Refresh explícito pós-criação: ver nota no AgentStatusToggle (flake de
  // revalidação da server action no build de produção).
  useEffect(() => {
    if (state.done && !state.error) router.refresh();
  }, [state.done, state.error, router]);

  return (
    <form action={formAction}>
      <h3 id="nova-fonte" style={{ fontSize: "0.85rem", color: "var(--text-muted)", margin: "0 0 10px" }}>
        Nova fonte
      </h3>
      <div className="form-row form-row-4">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="source-name">Nome da fonte</label>
          <input id="source-name" name="display_name" type="text" minLength={2} maxLength={160} autoComplete="off" required readOnly={pending} value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="source-type">Tipo</label>
          <select id="source-type" name="source_type" disabled={pending} value={sourceType} onChange={(event) => setSourceType(event.target.value)}>
            <option value="document">Documento</option>
            <option value="faq">FAQ</option>
            <option value="url">Página web (colar o texto)</option>
          </select>
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="source-classification">Classificação</label>
          <select id="source-classification" name="data_classification" disabled={pending} value={classification} onChange={(event) => setClassification(event.target.value)}>
            <option value="internal">Interno</option>
            <option value="confidential">Confidencial</option>
            <option value="restricted">Restrito</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending || content.invalid}>
          {pending ? "Processando..." : "Cadastrar"}
        </button>
      </div>
      <div className="field" style={{ margin: "12px 0 0" }}>
        <label htmlFor="source-content">Conteúdo (opcional)</label>
        <textarea
          id="source-content"
          name="content"
          rows={6}
          readOnly={pending}
          {...content.field}
          placeholder={CONTENT_PLACEHOLDER[sourceType] ?? CONTENT_PLACEHOLDER.document}
          style={{ resize: "vertical", fontSize: "0.82rem", lineHeight: 1.5 }}
        />
        {content.hint}
      </div>
      <p style={{ fontSize: "0.76rem", color: "var(--text-faint)", margin: "10px 0 0" }}>
        A fonte fica disponível para consulta após a indexação. Sem conteúdo, fica pendente.
        Acentos e emojis podem ocupar mais de um byte.
      </p>
      {state.error && <p className="form-error" role="alert" style={{ margin: "10px 0 0" }}>{state.error}</p>}
      {state.done && !state.error && !pending && !name && content.empty && (
        <p className="saved-flag" role="status" style={{ marginTop: 10 }}>✓ Fonte registrada.</p>
      )}
    </form>
  );
}
