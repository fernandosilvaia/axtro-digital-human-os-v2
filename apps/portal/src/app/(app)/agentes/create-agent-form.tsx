"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";

import { createAgent, type ResourceActionState } from "@/lib/actions/resources";

const initialState: ResourceActionState = { error: null, done: false };

export function CreateAgentForm() {
  const [state, formAction, pending] = useActionState(createAgent, initialState);
  const router = useRouter();
  const nameInput = useRef<HTMLInputElement>(null);

  // Refresh explícito pós-criação: ver nota no AgentStatusToggle (flake de
  // revalidação da server action no build de produção).
  useEffect(() => {
    if (state.done && !state.error) router.refresh();
  }, [state.done, state.error, router]);

  return (
    <form action={formAction}>
      <h3 id="novo-agente" style={{ fontSize: "0.85rem", color: "var(--text-muted)", margin: "0 0 10px" }}>
        Novo agente
      </h3>
      <div className="mary-template">
        <span className="mary-thumb" aria-hidden="true" />
        <p><strong>Mary · Seguro de vida</strong>Apresentações de Term Life e IUL. Depois de criar o rascunho, configure a vertical de qualificação e a persona de vídeo.</p>
        <button className="btn btn-ghost" type="button" onClick={() => {
          if (nameInput.current) { nameInput.current.value = "Mary"; nameInput.current.focus(); }
        }}>Usar nome Mary</button>
      </div>
      <div className="form-row form-row-3">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="agent-name">Nome do agente</label>
          <input ref={nameInput} id="agent-name" name="name" type="text" minLength={2} maxLength={120} autoComplete="off" required />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="agent-role">Papel</label>
          <select id="agent-role" name="role_type" defaultValue="sales" disabled>
            <option value="sales">Closer de vendas</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Criando..." : "Criar rascunho"}
        </button>
      </div>
      <p style={{ fontSize: "0.76rem", color: "var(--text-faint)", margin: "10px 0 0" }}>
        O agente é criado como rascunho, ative quando quiser. A disponibilidade de voz e avatar
        depende de onboarding e provisionamento aprovado pela plataforma.
      </p>
      {state.error && <p className="form-error" role="alert" style={{ margin: "10px 0 0" }}>{state.error}</p>}
      {state.done && !state.error && (
        <p className="saved-flag" role="status" style={{ marginTop: 10 }}>✓ Rascunho criado.</p>
      )}
    </form>
  );
}
