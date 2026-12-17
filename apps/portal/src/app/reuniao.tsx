"use client";

import { useEffect, useRef, useState } from "react";
import "./reuniao.css";

const steps = [
  { at: 3.8, label: "O cliente compara preços" },
  { at: 7.55, label: "A IA faz uma pergunta" },
  { at: 15.85, label: "O cliente pede a proposta" },
] as const;

const dialogue = [
  ["Lia", "Sou a Lia, assistente virtual. O que achou?"],
  ["Cliente", "Achei caro. A outra empresa cobra menos."],
  ["Lia", "E o treinamento da equipe, está incluído?"],
  ["Cliente", "Ah, lá é cobrado à parte."],
  ["Lia", "Aqui já está incluído. Começamos com a equipe?"],
  ["Cliente", "Pode mandar a proposta."],
] as const;

export function MeetingDemo() {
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
    <section className="landing-section meeting-demo" id="teste" aria-labelledby="meeting-heading">
      <div className="meeting-heading">
        <span className="section-kicker">Reunião simulada · 18 segundos</span>
        <h2 id="meeting-heading">Do “achei caro” ao <em>“pode mandar a proposta”.</em></h2>
      </div>
      <div className="meeting-layout">
        <div>
          <div className="meeting-film">
            <video ref={video} aria-label="Reunião simulada da Lia com um cliente fictício"
              width="1280" height="720" playsInline preload="none" controls={!cover || failed}
              src="/assets/digital-human/reuniao.mp4" poster="/assets/digital-human/reuniao.webp"
              onLoadedMetadata={seek} onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)}
              onPlay={() => { setCover(false); setPlaying(true); setFailed(false); }}
              onPause={() => setPlaying(false)}
              onEnded={() => { setPlaying(false); setCover(true); setCurrent(0); }}
              onError={() => { setPlaying(false); setFailed(true); }}>
              <track default kind="captions" srcLang="pt-BR" label="Português" src="/assets/digital-human/reuniao.vtt" />
            </video>
            {cover && !failed && (
              <button className="meeting-start" type="button" onClick={() => {
                play();
                video.current?.focus({ preventScroll:true });
              }} aria-label="Assistir à reunião">
                <span><svg width="27" height="27" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4.8C6 3.4 7.5 2.5 8.8 3.3l12 7.2c1.1.7 1.1 2.3 0 3l-12 7.2C7.5 21.5 6 20.6 6 19.2Z" /></svg></span>
              </button>
            )}
          </div>
          {failed && (
            <p role="alert">O vídeo não carregou. Leia a conversa abaixo ou <button type="button" onClick={() => play()}>tente novamente</button>.</p>
          )}
          <div className="meeting-foot">
            <span>Simulação gravada com IA · Personagens fictícios</span>
            <details>
              <summary>Ler conversa</summary>
              <dl>{dialogue.map(([who, line]) => <div key={line}><dt>{who}</dt><dd>{line}</dd></div>)}</dl>
            </details>
          </div>
        </div>
        <div className="meeting-notes">
          <h3>O que mudou a conversa?</h3>
          <p>A Lia descobre que o cliente comparou duas propostas com serviços diferentes. Ele mesmo percebe o que ficou de fora.</p>
          <div className="meeting-steps" role="group" aria-label="Ir para um trecho da reunião">
            {steps.map(({ at, label }, index) => (
              <button key={at} type="button" onClick={() => play(at)}
                aria-current={playing && current >= at && current < (steps[index + 1]?.at ?? Infinity) ? "step" : undefined}>
                <span>0:{String(Math.round(at)).padStart(2, "0")}</span>{label}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M3 1v10l8-5Z" /></svg>
              </button>
            ))}
          </div>
          <a href="#agendar" className="btn btn-primary">Quero testar com a minha oferta <span aria-hidden="true">→</span></a>
          <small>Teste ao vivo com a equipe. Horário sujeito a confirmação.</small>
        </div>
      </div>
    </section>
  );
}
