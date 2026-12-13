"use client";

import { useEffect, useRef, useState } from "react";

import { MaryRoom } from "../../../../components/mary/room-shell";
import styles from "../../../../components/mary/room.module.css";
import { buildLifeDeck } from "../../../../lib/presentation/life-deck";
import { maryTurn } from "../../../../lib/presentation/mary-guide";

const slides = buildLifeDeck({ language: "portuguese", agentName: "Mary", tenantName: "Axtro" }).slides;

export function MaryDemo() {
  const [turn, setTurn] = useState(() => maryTurn(""));
  const [question, setQuestion] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [notice, setNotice] = useState("");
  const [visited, setVisited] = useState<string[]>([]);
  const generation = useRef(0);
  const ownsSpeech = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const slide = slides.find(item => item.id === turn.slide);

  function silence() {
    generation.current++;
    if (ownsSpeech.current) window.speechSynthesis?.cancel();
    ownsSpeech.current = false;
  }

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) { silence(); setVoiceOn(false); }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); silence(); };
  }, []);

  function speak(text: string) {
    silence();
    const engine = window.speechSynthesis;
    const local = engine?.getVoices().filter(item => item.localService && /^pt[-_]BR$/i.test(item.lang));
    const voice = local?.find(item => /\b(Luciana|Francisca|Maria)\b/i.test(item.name)) ?? local?.[0];
    if (!voice || !window.SpeechSynthesisUtterance) {
      setNotice("Não encontrei uma voz local em português neste navegador. Você pode continuar por texto.");
      setVoiceOn(false);
      return;
    }
    const current = generation.current;
    const audio = new SpeechSynthesisUtterance(text.replaceAll("IUL", "i u ele").replaceAll("Term Life", "térm laife"));
    audio.lang = voice.lang;
    audio.voice = voice;
    audio.rate = 0.97;
    audio.onend = () => { if (generation.current === current) ownsSpeech.current = false; };
    const interrupted = () => {
      if (generation.current !== current) return;
      ownsSpeech.current = false;
      setVoiceOn(false);
      setNotice("A leitura foi interrompida. Continue por texto ou ative a voz novamente.");
    };
    audio.onerror = interrupted;
    ownsSpeech.current = true;
    setNotice("");
    setVoiceOn(true);
    try { engine.speak(audio); } catch { interrupted(); }
  }

  function answer(text: string) {
    const next = maryTurn(text, turn);
    silence();
    setQuestion("");
    setNotice("");
    setTurn(next);
    if (next.ended) { setVoiceOn(false); setVisited([]); }
    else {
      if (next.slide && next.slide !== "life-open") setVisited(old => Array.from(new Set([...old, next.slide!])));
      if (voiceOn) speak(next.speech);
    }
    title.current?.focus();
  }

  const topics = slides.filter(item => visited.includes(item.id) && item.id !== "life-next");
  return (
    <MaryRoom demo action={!turn.ended && <button type="button" className={styles.leave} onClick={() => answer("Encerrar")}>Encerrar</button>}>
      <div className={styles.meta}>
        <span className={styles.eyebrow}>{turn.ended ? "Fim da simulação" : "Conversa com Mary"}</span>
        {!turn.ended && <button className={styles.voice} type="button" aria-pressed={voiceOn} onClick={() => {
          if (voiceOn) { silence(); setVoiceOn(false); } else speak(turn.speech);
        }}>{voiceOn ? "Desligar voz" : "Ouvir Mary"}</button>}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h1 ref={title} tabIndex={-1}>{turn.ended ? "Até a próxima."
          : turn.topic === "introduction" ? "Quer compartilhar?"
          : turn.topic === "message" ? "Uma mensagem para você adaptar"
          : turn.topic === "skip" || turn.topic === "thanks" ? "Podemos continuar"
          : slide?.title ?? "Vamos esclarecer sua dúvida?"}</h1>
        <p className={styles.speech}>{turn.speech}</p>
      </div>
      {notice && <p className={styles.note} role="status">{notice}</p>}
      {turn.ended ? (
        <button className={styles.primary} type="button" onClick={() => { setTurn(maryTurn("")); title.current?.focus(); }}>Recomeçar demonstração</button>
      ) : (
        <>
          {turn.slide === "life-next" && !["message", "introduction", "skip"].includes(turn.topic) && topics.length > 0 && <aside className={styles.recap}>
            <strong>Para levar ao agente licenciado</strong>
            <ul>{topics.map(item => <li key={item.id}>{item.note}</li>)}</ul>
          </aside>}
          <div className={styles.choices} aria-label="Respostas sugeridas">
            {turn.choices.filter(choice => choice !== "Encerrar").map(choice => (
              <button key={choice} type="button" onClick={() => answer(choice)}>{choice}</button>
            ))}
          </div>
          <form className={styles.ask} onSubmit={event => { event.preventDefault(); if (question.trim()) answer(question); }}>
            <label htmlFor="life-question">Ou faça uma pergunta</label>
            <div>
              <input id="life-question" maxLength={220} autoComplete="off" value={question} onChange={event => setQuestion(event.target.value)}
                placeholder="E se eu já tiver seguro?" aria-describedby="no-data" />
              <button className={styles.primary} type="submit" disabled={!question.trim()}>Perguntar</button>
            </div>
            <small id="no-data">Use exemplos fictícios. A demonstração responde por temas.</small>
          </form>
        </>
      )}
    </MaryRoom>
  );
}
