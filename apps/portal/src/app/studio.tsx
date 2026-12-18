"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createCall, type Phase } from "../lib/lia/call";

const labels: Record<Phase, string> = {
  idle: "Até 2 min · Sem câmera",
  mic: "Permita o microfone no navegador.",
  connecting: "Conectando a Lia…",
  resume: "Ative o som para liberar a conversa.",
  live: "Ao vivo",
  ended: "Conversa encerrada. Quer receber uma proposta?",
  denied: "Microfone indisponível. Confira a permissão e tente de novo.",
  busy: "Sem vagas no momento. Veja a reunião gravada ou escolha seu plano.",
  error: "A conexão falhou. Confira sua rede ou veja a reunião gravada.",
};

export function Studio({ enabled, children }: { enabled: boolean, children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const current = useRef<ReturnType<typeof createCall> | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [muted, setMuted] = useState(false);
  const active = ["mic", "connecting", "resume", "live"].includes(phase);

  function begin() {
    if (!enabled || current.current || !video.current) return;
    document.querySelector<HTMLVideoElement>("#teste video")?.pause();
    const call = createCall(video.current, next => {
      if (current.current !== call) return;
      if (["ended", "denied", "busy", "error"].includes(next)) current.current = null;
      setPhase(next);
    });
    setMuted(false);
    current.current = call;
    void call.start();
  }

  useEffect(() => {
    const leave = () => current.current?.close();
    // Playing the recorded example is an explicit switch of speaker.
    const switchToExample = (event: Event) => {
      if (event.target instanceof HTMLVideoElement && event.target.closest("#teste")) leave();
    };
    const outside = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("#agendar, a[href='#implantacao'], a[href='#agendar']")) leave();
    };
    const navigate = () => {
      if (location.hash && location.hash !== "#lia" && location.hash !== "#top") leave();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("hashchange", navigate);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("click", outside, true);
    document.addEventListener("play", switchToExample, true);
    return () => {
      const previous = current.current;
      current.current = null;
      previous?.close();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("hashchange", navigate);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("click", outside, true);
      document.removeEventListener("play", switchToExample, true);
    };
  }, []);

  useEffect(() => {
    const panel = stage.current!;
    const enabled = matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)");
    let frame = 0;
    function reset() {
      cancelAnimationFrame(frame);
      panel.style.removeProperty("--studio-x");
      panel.style.removeProperty("--studio-y");
    }
    function move(event: PointerEvent) {
      if (!enabled.matches || event.pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = panel.getBoundingClientRect();
        panel.style.setProperty("--studio-x", String((event.clientX - box.left) / box.width - .5));
        panel.style.setProperty("--studio-y", String((event.clientY - box.top) / box.height - .5));
      });
    }
    enabled.addEventListener("change", reset);
    panel.addEventListener("pointermove", move);
    panel.addEventListener("pointerleave", reset);
    panel.addEventListener("pointercancel", reset);
    return () => {
      reset();
      enabled.removeEventListener("change", reset);
      panel.removeEventListener("pointermove", move);
      panel.removeEventListener("pointerleave", reset);
      panel.removeEventListener("pointercancel", reset);
    };
  }, []);

  return (
    <div ref={stage} className="studio" id="lia">
      <figure className="studio-plane" data-active={active} aria-label="Lia, closer de inteligência artificial">
        <div className="studio-photo">
          {children}
          <video playsInline ref={video} aria-label="Vídeo ao vivo da Lia" hidden={phase !== "live"} />
        </div>
        <span className="studio-badge"><i data-live={phase === "live"} /> Lia · IA da Axtro</span>
        <figcaption className="studio-scene">
          <div className="lia-line" role="status">
            {enabled ? labels[phase] : "Conversa ao vivo indisponível no momento."}
            {phase === "live" && (muted ? " · Microfone desligado" : " · Pode falar")}
          </div>
          {active ? (
            <div className="lia-actions">
              {phase === "resume" && <button type="button" onClick={() => void current.current?.play()}>Ativar som</button>}
              {phase === "live" && <>
                <button type="button" onClick={() => {
                  current.current?.mute(!muted);
                  setMuted(!muted);
                }}>{muted ? "Ligar microfone" : "Silenciar"}</button>
                <button type="button" onClick={() => current.current?.interrupt()}>Interromper</button>
              </>}
              <button type="button" className="lia-stop" onClick={() => current.current?.close()}>Encerrar</button>
            </div>
          ) : <>
            {enabled && phase !== "busy" && phase !== "ended" ? <>
              <button type="button" className="lia-start" onClick={begin} aria-describedby="lia-consent">
                <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>
                </svg>
                Conversar com a Lia
              </button>
              <p id="lia-consent">Ao iniciar, autorizo o envio da minha voz à Anam para conversar com a IA. <a href="/privacidade" target="_blank" rel="noopener">Privacidade</a></p>
            </> : <a className="lia-start" href={phase === "ended" ? "#implantacao" : "#teste"}>
              {phase === "ended" ? "Ver planos e pedir proposta" : "Assistir ao exemplo de 18 s"}
            </a>}
          </>}
        </figcaption>
      </figure>
    </div>
  );
}
