"use client";

import { useId, useState } from "react";

import { MAX_INGESTION_BYTES, measureKnowledgeContent } from "@/lib/knowledge-content";

export function useKnowledgeContent() {
  const [content, setContent] = useState("");
  const hintId = useId();
  const { bytes, error } = measureKnowledgeContent(content);
  return {
    clear: () => setContent(""),
    empty: bytes === 0,
    invalid: Boolean(error),
    field: {
      value: content,
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setContent(event.target.value),
      "aria-invalid": Boolean(error),
      "aria-describedby": hintId,
    },
    hint: (
      <div id={hintId} style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
        {bytes !== null && <span>{bytes.toLocaleString("pt-BR")} de {MAX_INGESTION_BYTES.toLocaleString("pt-BR")} bytes UTF-8 após divisão em trechos. </span>}
        {error && <span className="form-error" role="alert">{error}</span>}
      </div>
    ),
  };
}
