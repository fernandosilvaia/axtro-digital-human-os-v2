"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PRIVACY_PATH, type Locale } from "../lib/i18n/region";
import type { LiaLanguage } from "../lib/lia/consent";
import { createCall, type Phase } from "../lib/lia/call";

type Copy = {
  lang: string;
  phases: Record<Phase, string>;
  off: string;
  muted: string;
  speak: string;
  closing: string;
  auto: string;
  sound: string;
  unmute: string;
  mute: string;
  interrupt: string;
  end: string;
  start: string;
  consent: string;
  privacy: string;
  plans: string;
  example: string;
  specialist: string;
  figure: string;
  video: string;
  badge: string;
};

const pt: Copy = {
  lang: "pt-BR",
  phases: {
    idle: "Até 2 min · Sem câmera",
    mic: "Permita o microfone no navegador.",
    connecting: "Conectando a Lia…",
    resume: "Ative o som para liberar a conversa.",
    live: "Ao vivo",
    ended: "Conversa encerrada. Quer receber uma proposta?",
    denied: "Microfone indisponível. Confira a permissão e tente de novo.",
    busy: "Sem vagas no momento. Veja a reunião gravada ou escolha seu plano.",
    error: "A conexão falhou. Confira sua rede ou veja a reunião gravada.",
  },
  off: "Conversa ao vivo indisponível no momento.",
  muted: " · Microfone desligado",
  speak: " · Pode falar",
  closing: " · Últimos segundos",
  auto: "Idioma automático",
  sound: "Ativar som",
  unmute: "Ligar microfone",
  mute: "Silenciar",
  interrupt: "Interromper",
  end: "Encerrar",
  start: "Conversar com a Lia",
  consent: "Ao iniciar, autorizo o processamento da minha voz por serviços externos para conversar com a IA.",
  privacy: "Privacidade",
  plans: "Ver planos e pedir proposta",
  example: "Assistir ao exemplo de 18 s",
  specialist: "Falar com especialista",
  figure: "Lia, closer de inteligência artificial",
  video: "Vídeo ao vivo da Lia",
  badge: "Lia · IA da Axtro",
};

const zh: Copy = {
  lang: "zh-Hans",
  phases: {
    idle: "最多两分钟 · 不使用摄像头",
    mic: "请允许浏览器使用麦克风。",
    connecting: "正在连接 Lia…",
    resume: "请开启声音以开始对话。",
    live: "正在通话",
    ended: "对话已结束。想获取报价吗？",
    denied: "无法使用麦克风。请检查权限后重试。",
    busy: "暂无空位。您可以观看示例或选择方案。",
    error: "连接失败。请检查网络或观看示例。",
  },
  off: pt.off,
  muted: " · 已静音",
  speak: " · 请说话",
  closing: " · 即将结束",
  auto: "自动识别语言",
  sound: "开启声音",
  unmute: "打开麦克风",
  mute: "静音",
  interrupt: "打断",
  end: "结束",
  start: "和 Lia 对话",
  consent: "开始即表示我同意由第三方服务处理我的语音，以便与人工智能对话。无需摄像头，最长两分钟。",
  privacy: "隐私政策",
  plans: "查看方案并索取报价",
  example: "观看 18 秒示例",
  specialist: "预约专家通话",
  figure: pt.figure,
  video: pt.video,
  badge: pt.badge,
};

const en: Copy = {
  lang: "en",
  phases: {
    idle: "Up to 2 min · No camera",
    mic: "Allow the microphone in your browser.",
    connecting: "Connecting Lia…",
    resume: "Turn on the sound to start the conversation.",
    live: "Live",
    ended: "Conversation ended. Would you like a proposal?",
    denied: "Microphone unavailable. Check the permission and try again.",
    busy: "No slots right now. Watch the recorded meeting or choose your plan.",
    error: "The connection failed. Check your network or watch the recorded meeting.",
  },
  off: "Live conversation unavailable right now.",
  muted: " · Microphone off",
  speak: " · You can speak",
  closing: " · Final seconds",
  auto: "Automatic language",
  sound: "Turn on sound",
  unmute: "Turn on microphone",
  mute: "Mute",
  interrupt: "Interrupt",
  end: "End",
  start: "Talk to Lia",
  consent: "By starting, I authorize external services to process my voice so I can talk to the AI.",
  privacy: "Privacy",
  plans: "See plans and request a proposal",
  example: "Watch the 18 s example",
  specialist: "Talk to a specialist",
  figure: "Lia, artificial intelligence closer",
  video: "Live video of Lia",
  badge: "Lia · Axtro AI",
};

const es: Copy = {
  lang: "es-419",
  phases: {
    idle: "Hasta 2 min · Sin cámara",
    mic: "Permite el micrófono en el navegador.",
    connecting: "Conectando a Lia…",
    resume: "Activa el sonido para iniciar la conversación.",
    live: "En vivo",
    ended: "Conversación finalizada. ¿Quieres recibir una propuesta?",
    denied: "Micrófono no disponible. Revisa el permiso e inténtalo de nuevo.",
    busy: "Sin cupos por ahora. Mira la reunión grabada o elige tu plan.",
    error: "La conexión falló. Revisa tu red o mira la reunión grabada.",
  },
  off: "Conversación en vivo no disponible por ahora.",
  muted: " · Micrófono apagado",
  speak: " · Puedes hablar",
  closing: " · Últimos segundos",
  auto: "Idioma automático",
  sound: "Activar sonido",
  unmute: "Encender micrófono",
  mute: "Silenciar",
  interrupt: "Interrumpir",
  end: "Finalizar",
  start: "Conversar con Lia",
  consent: "Al iniciar, autorizo el procesamiento de mi voz por servicios externos para conversar con la IA.",
  privacy: "Privacidad",
  plans: "Ver planes y pedir propuesta",
  example: "Ver el ejemplo de 18 s",
  specialist: "Hablar con un especialista",
  figure: "Lia, closer de inteligencia artificial",
  video: "Video en vivo de Lia",
  badge: "Lia · IA de Axtro",
};

const copy: Record<LiaLanguage, Copy> = { pt, zh, en, es };

// Mesmo limite de call.ts: a conversa ao vivo dura até dois minutos.
const LIVE_SECONDS = 120;
const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

export function Studio({ enabled, children, locale = "pt" }: { enabled: boolean, children: ReactNode, locale?: Locale }) {
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const current = useRef<ReturnType<typeof createCall> | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  // The page language seeds the greeting. Speech recognition stays automatic.
  const [language, setLanguage] = useState<LiaLanguage>(locale);
  // Localize the existing Chinese controls and greeting without exposing the browser locale.
  useEffect(() => {
    if (/^zh(?:-|$)/i.test(navigator.language) && !current.current) setLanguage("zh");
  }, []);
  const t = copy[language];
  const [muted, setMuted] = useState(false);
  const active = ["mic", "connecting", "resume", "live"].includes(phase);
  // Tempo restante da conversa. O encerramento continua sendo o de call.ts.
  const [left, setLeft] = useState(LIVE_SECONDS);
  useEffect(() => {
    if (phase !== "live") return;
    const end = Date.now() + LIVE_SECONDS * 1000;
    const tick = () => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    // Ao sair do ar o relógio volta ao início, pronto para uma nova conversa.
    return () => { clearInterval(timer); setLeft(LIVE_SECONDS); };
  }, [phase]);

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
      <figure className="studio-plane" data-active={active} aria-label={t.figure}>
        <div className="studio-photo">
          {children}
          <video playsInline ref={video} aria-label={t.video} hidden={phase !== "live"} />
        </div>
        <span className="studio-badge"><i data-live={phase === "live"} /> {t.badge}
          {phase === "live" && <time className="lia-clock" aria-hidden="true">{clock(left)}</time>}
        </span>
        {enabled && !active && phase !== "busy" && phase !== "ended" && (
          <span className="lia-language" lang={t.lang}>{t.auto}</span>
        )}
        <figcaption className="studio-scene" lang={t.lang}>
          <div className="lia-line" role="status">
            {enabled ? t.phases[phase] : t.off}
            {phase === "live" && (left <= 20 ? t.closing : muted ? t.muted : t.speak)}
          </div>
          {active ? (
            <div className="lia-actions">
              {phase === "resume" && <button type="button" onClick={() => void current.current?.play()}>{t.sound}</button>}
              {phase === "live" && <>
                <button type="button" onClick={() => {
                  current.current?.mute(!muted);
                  setMuted(!muted);
                }}>{muted ? t.unmute : t.mute}</button>
                <button type="button" onClick={() => current.current?.interrupt()}>{t.interrupt}</button>
              </>}
              <button type="button" className="lia-stop" onClick={() => current.current?.close()}>{t.end}</button>
            </div>
          ) : <>
            {enabled && phase !== "busy" && phase !== "ended" ? <>
              <button type="button" className="lia-start" onClick={begin} aria-describedby="lia-consent">
                <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>
                </svg>
                {t.start}
              </button>
              <p id="lia-consent">{t.consent}{" "}
                <a href={PRIVACY_PATH[language === "zh" ? "pt" : language]} target="_blank" rel="noopener">{t.privacy}</a>
              </p>
            </> : <a className="lia-start" href={phase === "ended" ? "#implantacao" : "#teste"}>
              {phase === "ended" ? t.plans : t.example}
            </a>}
          </>}
        </figcaption>
      </figure>
      <a className="lia-specialist" href="#agendar" data-contact="specialist" lang={t.lang}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h3"/>
        </svg>
        {t.specialist}
        <span aria-hidden="true">→</span>
      </a>
    </div>
  );
}
