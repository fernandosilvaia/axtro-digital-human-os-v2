"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { issueMaryInvite, revokeMaryInvite } from "@/lib/actions/mary-video";
import styles from "./mary-invite.module.css";

type Props = { agentId: string; ready: boolean; crmStart?: string };
type Invitation = { id: string; url: string; startsAt: Date };
const MINUTE = 60_000;
const INVITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function localStart(value: string) {
  const start = new Date(value);
  // Reject silent normalization through a daylight-saving gap or invalid day.
  if (!Number.isFinite(start.getTime())) return null;
  const wall = new Date(start.getTime() - start.getTimezoneOffset() * MINUTE);
  return wall.toISOString().slice(0, 16) === value ? start : null;
}

function windowLabel(start: Date) {
  const format = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset",
  });
  return `de ${format.format(start.getTime() - 10 * MINUTE)} até ${format.format(start.getTime() + 30 * MINUTE)}`;
}

export function MaryInvite(props: Props) {
  return <Appointment key={props.agentId + (props.crmStart ?? "")} {...props} />;
}

function Appointment({ agentId, ready, crmStart }: Props) {
  const [zone, setZone] = useState("");
  const [value, setValue] = useState("");
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [manualId, setManualId] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => { setZone(Intl.DateTimeFormat().resolvedOptions().timeZone); }, []);
  const start = invite?.startsAt ?? (crmStart ? new Date(crmStart) : localStart(value));

  async function run(action: () => Promise<string>, failure: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    try { setNotice(await action()); }
    catch { setNotice(failure); }
    finally { pending.current = false; setBusy(false); }
  }

  function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !zone || invite) return;
    const delay = start ? start.getTime() - Date.now() : 0;
    if (!start || delay <= 0 || delay > 30 * 24 * 60 * MINUTE) {
      setNotice("Escolha um horário válido nos próximos 30 dias.");
      return;
    }
    void run(async () => {
      const result = await issueMaryInvite(agentId, start.toISOString());
      if (!result) return "Não foi possível emitir o convite. Confira o horário e a configuração da Mary.";
      setInvite({ ...result, startsAt: start });
      return "Convite criado. Copie o link e guarde o ID antes de sair.";
    }, "A emissão ficou sem confirmação. Confira com a equipe antes de repetir.");
  }

  function revoke(id: string) {
    if (!INVITE_ID.test(id)) {
      setNotice("Informe apenas o ID do convite.");
      return;
    }
    void run(async () => {
      if (await revokeMaryInvite(id) !== true) return "Revogação não confirmada. Confira o ID e se o convite já foi usado.";
      if (id === invite?.id) setInvite(null);
      setManualId("");
      return "Convite revogado.";
    }, "Não foi possível confirmar a revogação. Tente novamente.");
  }

  return (
    <section className={styles.panel} aria-label="Convites da Mary">
      <span className={styles.label}>Mary · Assistente de IA</span>
      <h2>Convite para a consulta</h2>
      <p>O link privado permite uma única entrada. Compartilhe só com o cliente agendado. Não há envio automático.</p>
      <p>Vídeo de até 10 minutos, sujeito a aprovação e custos de uso.</p>
      {!ready && <p className={styles.warning}>Emissão indisponível. A equipe precisa liberar a Mary para atendimentos reais.</p>}
      {crmStart && zone && start && !invite && (
        <p>Horário da Agenda · <strong>{new Intl.DateTimeFormat("pt-BR", {
          dateStyle: "full", timeStyle: "long", timeZone: zone,
        }).format(start)}</strong> · {zone}</p>
      )}
      {invite ? (
        <>
          <p><strong>Consulta em {invite.startsAt.toLocaleString("pt-BR", {dateStyle: "medium", timeStyle: "short"})}</strong> · {zone}</p>
          <p>ID para revogar <code>{invite.id}</code></p>
          <div className={styles.row}>
            {ready && <button className={styles.primary} type="button" disabled={busy} onClick={() => void run(async () => {
              await navigator.clipboard.writeText(invite.url);
              return "Link privado copiado.";
            }, "Cópia bloqueada. Permita o acesso à área de transferência e tente novamente.")}>Copiar link</button>}
            <button type="button" disabled={busy} onClick={() => revoke(invite.id)}>Revogar convite</button>
            <button type="button" disabled={busy} onClick={() => {
              setInvite(null); setValue(""); setNotice("Link ocultado. O convite anterior continua válido até ser usado, revogado ou expirar.");
            }}>Ocultar link</button>
          </div>
          <p>Ao ocultar o link ou sair, você perde o acesso à cópia. Guarde o ID para revogar depois.</p>
        </>
      ) : ready && (
        <form className={styles.row} onSubmit={issue}>
          {!crmStart && <label>Data e hora da consulta
            <input type="datetime-local" required value={value} disabled={busy || !zone} onChange={(event) => {
              setValue(event.currentTarget.value); setNotice("");
            }} />
          </label>}
          <button className={styles.primary} disabled={busy || !zone} type="submit">Gerar convite</button>
        </form>
      )}
      {!invite && ready && zone && <p>Fuso do navegador · {zone} · Até 30 dias de antecedência</p>}
      <p>{start && zone ? <>Entrada permitida <strong>{windowLabel(start)}</strong></> : "A entrada abre 10 minutos antes e fecha 30 minutos após o horário marcado."}</p>
      <details>
        <summary>Revogar pelo ID</summary>
        <p>A revogação vale para convites ainda sem uso. Uma chamada em andamento continua ativa.</p>
        <form className={styles.row} onSubmit={(event) => { event.preventDefault(); revoke(manualId.trim().toLowerCase()); }}>
          <label>ID do convite
            <input required maxLength={36} autoComplete="off" spellCheck={false} value={manualId} disabled={busy}
              onChange={(event) => { setManualId(event.currentTarget.value); setNotice(""); }} />
          </label>
          <button type="submit" disabled={busy}>Revogar pelo ID informado</button>
        </form>
      </details>
      <p role="status" className={styles.notice}>{busy ? "Aguarde…" : notice}</p>
    </section>
  );
}
