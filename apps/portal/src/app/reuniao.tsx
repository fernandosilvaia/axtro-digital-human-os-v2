"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "../lib/i18n/region";
import { meeting as en } from "./i18n/en";
import { meeting as es } from "./i18n/es";
import "./reuniao.css";

const times = [3.8, 7.55, 15.85] as const;

const pt = {
  steps: ["Objeção", "Pergunta", "Proposta"],
  dialogue: [
    ["Lia", "Sou a Lia, assistente virtual. O que achou?"],
    ["Cliente", "Achei caro. A outra empresa cobra menos."],
    ["Lia", "E o treinamento da equipe, está incluído?"],
    ["Cliente", "Ah, lá é cobrado à parte."],
    ["Lia", "Aqui já está incluído. Começamos com a equipe?"],
    ["Cliente", "Pode mandar a proposta."],
  ],
  heading: "Exemplo de venda",
  video: "Reunião simulada da Lia com um cliente fictício",
  watch: "Assistir à reunião",
  failed: ["O vídeo não carregou. Leia a conversa abaixo ou ", "tente novamente", "."],
  foot: "Simulação gravada com IA · Personagens fictícios",
  read: "Ler conversa",
  chapters: "Ir para um trecho da reunião",
  live: "Quero conversar com a Lia",
  // O áudio do vídeo é em português. Os outros idiomas recebem legendas próprias.
  captions: null as { lang: string, label: string, src: string, note: string } | null,
};
export type MeetingCopy = typeof pt;
const copy: Record<Locale, MeetingCopy> = { pt, en, es };

export function MeetingDemo({ locale = "pt" }: { locale?: Locale }) {
  const t = copy[locale];
  const steps = times.map((at, index) => ({ at, label: t.steps[index] }));
  const video = useRef<HTMLVideoElement>(null);
  const attempt = useRef(0);
  const initialTime = useRef<number | null>(null);
  const [cover, setCover] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const player = video.current!;
    if (player.paused && !player.currentTime) setCover(true);
    const pause = () => { if (document.hidden) player.pause(); };
    const observer = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(([entry]) => {
      // A notificação pode ter sido enfileirada antes de um salto de capítulo.
      if (entry && !entry.isIntersecting) {
        const rect = player.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) player.pause();
      }
    }) : undefined;
    observer?.observe(player);
    document.addEventListener("visibilitychange", pause);
    return () => {
      attempt.current++;
      player.pause();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", pause);
    };
  }, []);

  function seek() {
    const player = video.current;
    if (player && player.readyState > 0 && initialTime.current !== null) {
      player.currentTime = initialTime.current;
      initialTime.current = null;
    }
  }

  function play(at = 0) {
    const player = video.current!;
    const id = ++attempt.current;
    const rect = player.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      player.scrollIntoView({ block: "center", behavior: "instant" });
    }
    if (failed || player.error) player.load();
    setFailed(false);
    setCover(false);
    initialTime.current = at;
    seek();
    player.play().catch(error => {
      if (id === attempt.current && error.name !== "AbortError") setFailed(true);
    });
  }

  return (
    <div className="meeting-demo" id="teste">
      <div className="meeting-heading">
        <span>{t.heading}</span>
        <span>00:18</span>
      </div>
      <div className="meeting-film">
        <video ref={video} aria-label={t.video}
          width="1280" height="720" playsInline preload="none" controls={!cover || failed}
          src="/assets/digital-human/reuniao.mp4" poster="/assets/digital-human/reuniao.webp"
          onLoadedMetadata={seek} onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)}
          onPlay={() => { setCover(false); setPlaying(true); setFailed(false); }}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setCover(true); setCurrent(0); }}
          onError={() => { setPlaying(false); setFailed(true); }}>
          {t.captions
            ? <track default kind="captions" srcLang={t.captions.lang} label={t.captions.label} src={t.captions.src} />
            : <track default kind="captions" srcLang="pt-BR" label="Português" src="/assets/digital-human/reuniao.vtt" />}
        </video>
        {cover && !failed && (
          <button className="meeting-start" type="button" onClick={() => {
            play();
            video.current?.focus({ preventScroll:true });
          }} aria-label={t.watch}>
            <span><svg width="27" height="27" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4.8C6 3.4 7.5 2.5 8.8 3.3l12 7.2c1.1.7 1.1 2.3 0 3l-12 7.2C7.5 21.5 6 20.6 6 19.2Z" /></svg></span>
          </button>
        )}
      </div>
      {failed && (
        <p role="alert">{t.failed[0]}<button type="button" onClick={() => play()}>{t.failed[1]}</button>{t.failed[2]}</p>
      )}
      <div className="meeting-foot">
        <span>{t.foot}{t.captions && <> · {t.captions.note}</>}</span>
        <details>
          <summary>{t.read}</summary>
          <dl>{t.dialogue.map(([who, line]) => <div key={line}><dt>{who}</dt><dd>{line}</dd></div>)}</dl>
        </details>
      </div>
      <div className="meeting-steps" role="group" aria-label={t.chapters}>
        {steps.map(({ at, label }, index) => (
          <button key={at} type="button" onClick={() => play(at)}
            aria-current={playing && current >= at && current < (steps[index + 1]?.at ?? Infinity) ? "step" : undefined}>
            <span>0:{String(Math.round(at)).padStart(2, "0")}</span>{label}
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 1v10l8-5Z" /></svg>
          </button>
        ))}
      </div>
      <a href="#lia" className="meeting-live">{t.live} <span aria-hidden="true">→</span></a>
    </div>
  );
}
