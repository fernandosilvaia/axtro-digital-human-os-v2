"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LiaLanguage } from "../lib/lia/consent";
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

const mandarin: Record<Phase, string> = {
  idle: "最多两分钟 · 不使用摄像头",
  mic: "请允许浏览器使用麦克风。",
  connecting: "正在连接 Lia…",
  resume: "请开启声音以开始对话。",
  live: "正在通话",
  ended: "对话已结束。想获取报价吗？",
  denied: "无法使用麦克风。请检查权限后重试。",
  busy: "暂无空位。您可以观看示例或选择方案。",
  error: "连接失败。请检查网络或观看示例。",
};

export function Studio({ enabled, children }: { enabled: boolean, children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const current = useRef<ReturnType<typeof createCall> | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [language, setLanguage] = useState<LiaLanguage>("pt");
  // Localize the existing Chinese controls and greeting without exposing the browser locale.
  useEffect(() => {
    if (/^zh(?:-|$)/i.test(navigator.language) && !current.current) setLanguage("zh");
  }, []);
  const zh = language === "zh";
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
    void call.start(language);
  }

  useEffect(() => {
    const leave = () => current.current?.close();
    // Playing the recorded example is an explicit switch of speaker.
    const switchToExample = (event: Event) => {
      if (event.target instanceof HTMLVideoElement && event.target.closest("#teste")) leave();
    };
    const outside = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("#agendar") ||
          (event.type === "click" && event.target.closest("a[href='#implantacao'], a[href='#agendar']"))) leave();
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
        {enabled && !active && phase !== "busy" && phase !== "ended" && (
          <span className="lia-language" lang={zh ? "zh-Hans" : "pt-BR"}>
            {zh ? "自动识别语言" : "Idioma automático"}
          </span>
        )}
        <figcaption className="studio-scene" lang={zh ? "zh-Hans" : "pt-BR"}>
          <div className="lia-line" role="status">
            {enabled ? (zh ? mandarin : labels)[phase] : "Conversa ao vivo indisponível no momento."}
            {phase === "live" && (zh ? (muted ? " · 已静音" : " · 请说话") : (muted ? " · Microfone desligado" : " · Pode falar"))}
          </div>
          {active ? (
            <div className="lia-actions">
              {phase === "resume" && <button type="button" onClick={() => void current.current?.play()}>{zh ? "开启声音" : "Ativar som"}</button>}
              {phase === "live" && <>
                <button type="button" onClick={() => {
                  current.current?.mute(!muted);
                  setMuted(!muted);
                }}>{zh ? (muted ? "打开麦克风" : "静音") : (muted ? "Ligar microfone" : "Silenciar")}</button>
                <button type="button" onClick={() => current.current?.interrupt()}>{zh ? "打断" : "Interromper"}</button>
              </>}
              <button type="button" className="lia-stop" onClick={() => current.current?.close()}>{zh ? "结束" : "Encerrar"}</button>
            </div>
          ) : <>
            {enabled && phase !== "busy" && phase !== "ended" ? <>
              <button type="button" className="lia-start" onClick={begin} aria-describedby="lia-consent">
                <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>
                </svg>
                {zh ? <span lang="zh-Hans">和 Lia 对话</span> : "Conversar com a Lia"}
              </button>
              <p id="lia-consent">{zh
                ? <span lang="zh-Hans">开始即表示我同意由第三方服务处理我的语音，以便与人工智能对话。无需摄像头，最长两分钟。</span>
                : "Ao iniciar, autorizo o processamento da minha voz por serviços externos para conversar com a IA."}{" "}
                <a href="/privacidade" target="_blank" rel="noopener">{zh ? "隐私政策" : "Privacidade"}</a>
              </p>
            </> : <a className="lia-start" href={phase === "ended" ? "#implantacao" : "#teste"}>
              {zh ? (phase === "ended" ? "查看方案并索取报价" : "观看 18 秒示例")
                : (phase === "ended" ? "Ver planos e pedir proposta" : "Assistir ao exemplo de 18 s")}
            </a>}
          </>}
        </figcaption>
      </figure>
      <a className="lia-specialist" href="#agendar" data-contact="specialist" lang={zh ? "zh-Hans" : "pt-BR"}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h3"/>
        </svg>
        {zh ? "预约专家通话" : "Falar com especialista"}
        <span aria-hidden="true">→</span>
      </a>
    </div>
  );
}
