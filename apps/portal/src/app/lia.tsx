"use client";

import { useEffect, useRef, useState } from "react";
import "./legendas.css";

// Os pontos de entrada em segundos seguem as falas dos quatro vídeos públicos.
// A transcrição acessível usa as mesmas frases e só muda ao trocar o vídeo.
const CLIPS = [
  {
    key: "offer", question: "O que você faz?",
    cues: [
      [0, "Eu apresento seu produto em vídeo"],
      [1.86, "e respondo com as informações"],
      [3.60, "que você aprova."],
      [5.20, "Que dúvida o cliente"],
      [6.32, "sempre traz antes de comprar?"],
    ],
  },
  {
    key: "cost", question: "Achei caro",
    cues: [
      [0, "Entendo."],
      [0.66, "Vamos começar com uma única oferta"],
      [2.46, "e medir quantas conversas"],
      [4.18, "viram reuniões."],
      [5.56, "Quanto uma nova venda"],
      [6.54, "deixa para a sua empresa?"],
    ],
  },
  {
    key: "crm", question: "E o meu CRM?",
    cues: [
      [0, "Qual sistema sua equipe usa?"],
      [2.00, "A gente precisa conferir"],
      [3.46, "a integração e combinar"],
      [4.74, "quais dados podem ser enviados."],
    ],
  },
  {
    key: "test", question: "Como testar?",
    cues: [
      [0, "Podemos ensaiar uma conversa"],
      [1.66, "em português,"],
      [2.36, "com um produto fictício."],
      [4.14, "Experimente me interromper"],
      [5.54, "ou perguntar sobre o preço."],
    ],
  },
] as const;

export function LiaPreview() {
  const player = useRef<HTMLVideoElement>(null);
  const generation = useRef(0);
  const [clip, select] = useState<(typeof CLIPS)[number]>();
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [caption, setCaption] = useState("");

  function syncCaption(video: HTMLVideoElement) {
    if (!clip || video.ended || video.error || video.readyState < 2) {
      setCaption("");
      return;
    }
    const cue = clip.cues.findLast(([start]) => start <= video.currentTime);
    setCaption(cue?.[1] ?? "");
  }

  useEffect(() => {
    const video = player.current!;
    const pauseIfHidden = () => { if (document.hidden) video.pause(); };
    const observer = typeof IntersectionObserver === "undefined" ? null :
      new IntersectionObserver(([entry]) => { if (entry && !entry.isIntersecting) video.pause(); });
    observer?.observe(video);
    document.addEventListener("visibilitychange", pauseIfHidden);
    return () => {
      generation.current++;
      video.pause();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", pauseIfHidden);
    };
  }, []);

  function play(next: (typeof CLIPS)[number]) {
    const video = player.current!;
    const current = ++generation.current;
    if (next !== clip || failed) {
      video.pause();
      video.src = "/assets/digital-human/lia-" + next.key + ".mp4";
      select(next);
      setCaption("");
      setFailed(false);
    }
    video.play().catch(error => {
      if (current === generation.current && error.name !== "AbortError") setFailed(true);
    });
  }

  return (
    <div id="teste" className="lia-demo" role="group" aria-label="Teste guiado com Lia">
      <div className="lia-frame" data-caption={Boolean(caption && !failed)}>
        <video ref={player} playsInline preload="none" poster="/assets/digital-human/lia.webp"
          aria-label="Lia, agente de IA da Axtro" aria-describedby="lia-transcript"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onPlaying={event => syncCaption(event.currentTarget)}
          onTimeUpdate={event => syncCaption(event.currentTarget)}
          onEnded={() => setCaption("")}
          onError={() => { setPlaying(false); setFailed(true); }} />
        <span className="lia-id"><b>Lia</b> · Agente de IA</span>
        {caption && !failed && (
          <span className="lia-caption" key={caption} aria-hidden="true">{caption}</span>
        )}
        <button className="lia-listen" type="button"
          onClick={() => playing ? player.current?.pause() : play(clip ?? CLIPS[0])}>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
            <path d={playing ? "M4 3h4v14H4zM12 3h4v14h-4z" : "M5 2v16l13-8z"} />
          </svg>
          <span className="lia-action">{playing ? "Pausar" : failed ? "Tentar de novo" : clip ? "Ouvir resposta" : "Ouvir a Lia"}</span>
          <span className="lia-wave" aria-hidden="true" data-speaking={playing}>
            {[6, 14, 19, 10, 15, 8, 4].map((height,i) => <i key={i} style={{height, animationDelay: i * -0.12 + "s"}} />)}
          </span>
        </button>
      </div>
      <div className="lia-choices">
        <p>Escolha uma pergunta <span>Vídeos pré-gravados</span></p>
        <div>
          {CLIPS.map(item => (
            <button key={item.key} type="button" aria-pressed={item === clip}
              onClick={() => play(item)}>{item.question}</button>
          ))}
        </div>
      </div>
      <p role="status" id="lia-transcript">
        {failed && <strong>Vídeo indisponível. </strong>}{clip?.cues.map(([, text]) => text).join(" ")}
      </p>
      <noscript>Ative o JavaScript para ouvir os vídeos ou <a href="/assets/digital-human/lia-offer.mp4">abra a apresentação da Lia</a>.</noscript>
    </div>
  );
}
