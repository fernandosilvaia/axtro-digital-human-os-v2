"use client";

import { useEffect, useRef, useState } from "react";

const CLIPS = [
  { key: "offer", question: "O que você faz?", answer: "Eu apresento seu produto em vídeo e respondo com as informações que você aprova. Que dúvida o cliente sempre traz antes de comprar?" },
  { key: "cost", question: "Achei caro", answer: "Entendo. Vamos começar com uma única oferta e medir quantas conversas viram reuniões. Quanto uma nova venda deixa para a sua empresa?" },
  { key: "crm", question: "E o meu CRM?", answer: "Qual sistema sua equipe usa? A gente precisa conferir a integração e combinar quais dados podem ser enviados." },
  { key: "test", question: "Como testar?", answer: "Podemos ensaiar uma conversa em português, com um produto fictício. Experimente me interromper ou perguntar sobre o preço." },
] as const;

export function LiaPreview() {
  const player = useRef<HTMLVideoElement>(null);
  const generation = useRef(0);
  const [clip, select] = useState<(typeof CLIPS)[number]>();
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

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
      setFailed(false);
    }
    video.play().catch(error => {
      if (current === generation.current && error.name !== "AbortError") setFailed(true);
    });
  }

  return (
    <div id="teste" className="lia-demo" role="group" aria-label="Teste guiado com Lia">
      <div className="lia-frame">
        <video ref={player} playsInline preload="none" poster="/assets/digital-human/lia.webp"
          aria-label="Lia, agente de IA da Axtro" aria-describedby="lia-transcript"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onError={() => { setPlaying(false); setFailed(true); }} />
        <span className="lia-id"><b>Lia</b> · Agente de IA</span>
        <button className="lia-listen" type="button"
          onClick={() => playing ? player.current?.pause() : play(clip ?? CLIPS[0])}>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor">
            <path d={playing ? "M4 3h4v14H4zM12 3h4v14h-4z" : "M5 2v16l13-8z"} />
          </svg>
          {playing ? "Pausar" : failed ? "Tentar de novo" : clip ? "Ouvir resposta" : "Ouvir a Lia"}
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
        {failed && <strong>Vídeo indisponível. </strong>}{clip?.answer}
      </p>
      <noscript>Ative o JavaScript para ouvir os vídeos ou <a href="/assets/digital-human/lia-offer.mp4">abra a apresentação da Lia</a>.</noscript>
    </div>
  );
}
