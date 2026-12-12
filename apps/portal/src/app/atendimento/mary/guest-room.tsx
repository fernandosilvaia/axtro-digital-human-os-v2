"use client";

import type { DailyCall } from "@daily-co/daily-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { MaryRoom } from "@/components/mary/room-shell";
import styles from "@/components/mary/room.module.css";
import { joinMaryVideo, requestMaryReview, stopMaryVideo } from "@/lib/actions/mary-video";
import { billionSlides, followLifePresentation } from "@/lib/presentation/billion-life";
import type { MARY_DISCLOSURE } from "@/lib/closers/mary-policy";
import type { PortalChannelConsentConfirmation } from "@/lib/runtime/portal-channel-runtime-bridge";

type Phase = "loading" | "invalid" | "ready" | "starting" | "room" | "refused" | "ending" | "closed" | "uncertain" | "failed";
type Props = { enabled: boolean; notice: typeof MARY_DISCLOSURE; noticeHash: string };
const EMPTY = { disclosure: false, essentialProcessing: false, recording: false, transcription: false, behavioralAnalysis: false, visualAnalysis: false };
const messages = {
  loading: "Preparando a entrada…",
  invalid: "Abra o convite completo que recebeu da equipe. O link é individual.",
  refused: "Você optou por sair. Nenhuma chamada foi iniciada.",
  failed: "Não foi possível abrir a sala. Confira o horário e peça à equipe que verifique o convite antes de tentar novamente.",
  ending: "Você saiu da sala. Aguardando confirmação do serviço de vídeo…",
  closed: "O serviço de vídeo aceitou o pedido de encerramento.",
  uncertain: "Você saiu da sala. O encerramento remoto ainda não foi confirmado. Tente novamente em um minuto ou avise a equipe.",
};

export function GuestRoom({ enabled, notice, noticeHash }: Props) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [following, setFollowing] = useState("life-open");
  const [selected, setSelected] = useState<string | null>(null);
  const slide = billionSlides.find(item => item.id === (selected ?? following));
  const [consent, setConsent] = useState<PortalChannelConsentConfirmation>(EMPTY);
  const frame = useRef<HTMLDivElement>(null);
  const invitation = useRef("");
  const stopKey = useRef("");
  const generation = useRef(0);
  const call = useRef<DailyCall | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const closing = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(false);

  const [review, setReview] = useState<"idle" | "confirm" | "pending" | "failed" | "done">("idle");
  const [protocol, setProtocol] = useState("");
  const locked = useRef(false);

  async function confirmReview() {
    if (locked.current || !mounted.current || closing.current || !call.current || !stopKey.current
      || phase !== "room" || following === "closed" || (review !== "confirm" && review !== "failed")) return;
    locked.current = true;
    const attempt = generation.current;
    setReview("pending");
    let timer: number | undefined;
    const id = await Promise.race([
      requestMaryReview(stopKey.current, true).catch(() => null),
      new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), 12_000); }),
    ]);
    window.clearTimeout(timer);
    if (!mounted.current || generation.current !== attempt) return;
    if (id) {
      setProtocol(id);
      setReview("done");
    } else {
      locked.current = false;
      setReview("failed");
    }
  }

  const leave = useCallback(async () => {
    if (closing.current || !stopKey.current) return;
    const key = stopKey.current;
    generation.current++;
    window.clearTimeout(timeout.current);
    const local = call.current;
    call.current = null;
    if (local) void local.destroy().catch(() => undefined);
    if (mounted.current) setPhase("ending");
    // A stalled transport must not strand the visitor on the waiting screen.
    let timer: number | undefined;
    const pending = Promise.race([
      stopMaryVideo(key).catch(() => false),
      new Promise<boolean>(resolve => { timer = window.setTimeout(() => resolve(false), 15_000); }),
    ]);
    closing.current = pending;
    const accepted = await pending;
    window.clearTimeout(timer);
    if (accepted) stopKey.current = "";
    closing.current = null;
    if (mounted.current) setPhase(accepted ? "closed" : "uncertain");
  }, []);

  useEffect(() => {
    mounted.current = true;
    const hash = window.location.hash.slice(1);
    if (hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      if (/^[a-f0-9]{64}$/.test(hash)) invitation.current = hash;
    }
    setPhase(invitation.current ? "ready" : "invalid");
    const hide = () => { void leave(); };
    window.addEventListener("pagehide", hide);
    return () => { mounted.current = false; window.removeEventListener("pagehide", hide); void leave(); };
  }, [leave]);

  async function enter() {
    if (!enabled || phase !== "ready" || !invitation.current || !Object.values(consent).every(Boolean)) return;
    const attempt = ++generation.current;
    const current = () => generation.current === attempt && mounted.current;
    const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, "0")).join("");
    stopKey.current = key;
    const token = invitation.current;
    invitation.current = "";
    setPhase("starting");
    timeout.current = window.setTimeout(() => { if (current()) void leave(); }, 45_000);
    try {
      const access = await joinMaryVideo(token, key, consent, noticeHash);
      if (!current()) {
        // Closing before the provider receipt was bound can precede a late join.
        if (access) {
          await closing.current;
          if (stopKey.current === key) await leave();
        }
        return;
      }
      if (!access) {
        window.clearTimeout(timeout.current);
        stopKey.current = "";
        setPhase("failed");
        return;
      }
      if (access.schema_version !== "2.0.0" || typeof access.conversationId !== "string"
        || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,64}$/.test(access.conversationId)
        || typeof access.url !== "string" || access.url.length > 512
        || typeof access.meetingToken !== "string" || access.url.includes(access.meetingToken)
        || !/^https:\/\/tavus[.]daily[.]co\/[A-Za-z0-9_-]+$/.test(access.url)
        || !/^[a-zA-Z0-9_.-]{16,8192}$/.test(access.meetingToken)) throw new Error("Invalid room");
      const Daily = (await import("@daily-co/daily-js")).default;
      if (!current()) return;
      if (!frame.current) throw new Error("Room unavailable");
      const room = Daily.createFrame(frame.current, {
        showLeaveButton: true, iframeStyle: { width: "100%", height: "100%", border: "0" },
      });
      call.current = room;
      const ended = () => { if (current()) void leave(); };
      room.on("left-meeting", ended).on("error", ended);
      const follow = followLifePresentation(access.conversationId);
      room.on("app-message", event => {
        if (!current() || call.current !== room) return;
        const next = follow(event.data);
        if (next) setFollowing(next);
      });
      await room.join({ url: access.url, token: access.meetingToken, userName: "Participante" });
      if (!current()) return;
      window.clearTimeout(timeout.current);
      setPhase("room");
    } catch {
      if (current()) void leave();
    }
  }

  const inRoom = phase === "starting" || phase === "room";
  return <MaryRoom organization={enabled ? "Billion Insurance Group" : undefined} portrait={!inRoom} action={inRoom &&
    <button type="button" className={styles.leave} onClick={() => void leave()}>Encerrar chamada</button>}>
    <span className={styles.eyebrow}>Mary · Assistente de IA</span>
    {inRoom ? (
      <>
        <h1 className={styles.videoTitle} role="status">{phase === "starting" ? "Preparando sua videochamada…" : "Sala de atendimento"}</h1>
        <div className={styles.consultation}>
          <div className={styles.video} ref={frame} />
          {phase === "room" && following !== "closed" && slide && (
            <aside className={styles.visualAid} aria-label="Apresentação de seguro de vida">
              <label htmlFor="life-topic">Acompanhe a apresentação</label>
              <select id="life-topic" value={selected ?? ""} onChange={e => setSelected(e.target.value || null)}>
                <option value="">Acompanhar a Mary</option>
                {billionSlides.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
              <div aria-live="polite" aria-atomic="true">
                <h2>{slide.title}</h2>
                <p>{slide.subtitle}</p>
                <ul>{slide.bullets?.map(line => <li key={line}>{line}</li>)}</ul>
                <p className={styles.reflection}>{slide.note}</p>
              </div>
              {selected && <button type="button" onClick={() => setSelected(null)}>Voltar a acompanhar a Mary</button>}
              <div className={styles.review} aria-live="polite">
                {review === "idle" ? <button type="button" className={styles.primary} onClick={() => setReview("confirm")}>Pedir revisão</button>
                  : review === "done" ? <p>Pedido registrado. Protocolo <strong>{protocol}</strong>. Guarde o código para consultar a equipe. Nenhuma apólice foi contratada.</p>
                  : review === "pending" ? <p>Registrando pedido…</p>
                  : <>
                    {review === "failed" && <p role="alert">Não consegui confirmar o registro. Você pode tentar novamente sem duplicar o pedido.</p>}
                    <p>Autorizo registrar um pedido de revisão com um agente licenciado. O responsável pelo convite verá o horário e o código. Isto não contrata seguro nem autoriza contato automático.</p>
                    <button type="button" className={styles.primary} onClick={() => void confirmReview()}>Confirmar pedido</button>
                    <button type="button" onClick={() => setReview("idle")}>Agora não</button>
                  </>}
              </div>
            </aside>
          )}
          {following === "closed" && <p role="status">A conversa terminou. Use “Encerrar chamada” para sair da sala.</p>}
        </div>
      </>
    ) : phase === "ready" && enabled ? (
      <>
        <h1>Antes de começar</h1>
        <p className={styles.speech}>{notice.title} {notice.detail}</p>
        <fieldset className={styles.permissions}>
          <legend>Para usar esta sala, confirme cada finalidade.</legend>
          {Object.entries(notice.purposes).map(([name, label]) => (
            <label key={name}><input type="checkbox" checked={consent[name as keyof typeof consent]}
              onChange={event => setConsent({ ...consent, [name]: event.target.checked })}/>{label}</label>
          ))}
        </fieldset>
        <div className={styles.choices}>
          <button className={styles.primary} type="button" disabled={!Object.values(consent).every(Boolean)} onClick={() => void enter()}>Entrar na videochamada</button>
          <button type="button" onClick={() => { invitation.current = ""; setConsent(EMPTY); setPhase("refused"); }}>Prefiro sair</button>
        </div>
      </>
    ) : (
      <>
        <h1>{phase === "closed" || phase === "refused" ? "Obrigada pelo seu tempo." : "Sua consulta de seguro de vida"}</h1>
        <p className={styles.speech} role="status">{phase === "ready" ? "A sala de vídeo está indisponível. Fale com a equipe que marcou a consulta." : messages[phase]}</p>
        {phase === "uncertain" && <button className={styles.primary} onClick={() => void leave()}>Tentar encerrar novamente</button>}
        {(phase === "invalid" || phase === "failed" || phase === "ready") && <a className={styles.link} href="/demo/mary">Ver demonstração sem câmera ou microfone</a>}
      </>
    )}
  </MaryRoom>;
}
