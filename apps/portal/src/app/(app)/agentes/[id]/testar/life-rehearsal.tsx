"use client";

import { useState } from "react";
import { buildLifeDeck, LIFE_PRESENTATION, maryPresentation, type LifeDeckLanguage } from "@/lib/presentation/life-deck";
import styles from "./life-rehearsal.module.css";

const copy = {
  portuguese: {
    actions: ["Abertura", "Term Life", "IUL", "Comparar", "Próximo passo"],
    preview: "Ensaio privado", back: "Voltar", next: "Avançar", restart: "Recomeçar",
    cue: "Pergunte e ouça", prompt: "Exemplo de abertura", exit: "Sair do ensaio",
    caution: "Assistente de IA · Educação em seguros · Sem cotação ou gravação",
    checkpoint: "Perguntas do cliente",
    questions: [
      ["O que acontece se o prazo acabar?", "No Term Life, a proteção termina no prazo contratado. Confira se há renovação, quanto ela pode custar e se ainda existe opção de conversão."],
      ["O piso de juros protege todo o meu saldo?", "O piso se aplica ao crédito de juros. Custos e outros encargos continuam e podem diminuir o saldo. Peça uma ilustração com créditos menores e confira quando a cobertura poderia terminar."],
      ["Quanto vai custar para mim?", "Uma cotação individual depende do produto e da análise da seguradora. Um profissional licenciado pode comparar propostas com a mesma cobertura e mostrar as condições."],
    ],
  },
  english: {
    actions: ["Opening", "Term Life", "IUL", "Compare", "Next step"],
    preview: "Private rehearsal", back: "Back", next: "Next", restart: "Restart",
    cue: "Ask and listen", prompt: "Sample opening", exit: "Exit rehearsal",
    caution: "AI assistant · Insurance education · No quote or recording",
    checkpoint: "Client questions",
    questions: [
      ["What happens when the term ends?", "Term coverage ends at the end of the policy period. Check renewal availability, possible price changes and any remaining conversion window."],
      ["Does the floor protect my cash value?", "The floor applies to interest credits. Costs and other charges can still reduce the cash value. Ask for an illustration with lower credits and check when coverage could lapse."],
      ["How much will it cost me?", "An individual quote depends on the product and insurer review. A licensed agent can compare quotes for the same coverage and explain the terms."],
    ],
  },
  spanish: {
    actions: ["Inicio", "Term Life", "IUL", "Comparar", "Siguiente paso"],
    preview: "Ensayo privado", back: "Atrás", next: "Siguiente", restart: "Reiniciar",
    cue: "Pregunte y escuche", prompt: "Ejemplo de apertura", exit: "Salir del ensayo",
    caution: "Asistente de IA · Educación sobre seguros · Sin cotización ni grabación",
    checkpoint: "Preguntas del cliente",
    questions: [
      ["¿Qué pasa al terminar el plazo?", "La cobertura temporal termina al vencer el plazo. Revise si se puede renovar, cuánto podría costar y si queda tiempo para convertirla."],
      ["¿El piso protege mi valor en efectivo?", "El piso se aplica al crédito de intereses. Los costos y cargos pueden reducir el saldo. Pida una ilustración con créditos menores y revise cuándo podría terminar la cobertura."],
      ["¿Cuánto me costará?", "La cotización individual depende del producto y de la evaluación de la aseguradora. Un agente con licencia puede comparar propuestas con la misma cobertura y explicar las condiciones."],
    ],
  },
} as const;

const languages = [
  ["portuguese", "pt-BR", "Português"], ["english", "en", "English"], ["spanish", "es", "Español"],
] as const;
const sections = ["life-open", "life-term", "life-iul", "life-compare", "life-next"];

export function LifeRehearsal({ initialLanguage, agentName, tenantName }: { initialLanguage: LifeDeckLanguage; agentName: string; tenantName: string }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState(initialLanguage);
  const [current, setCurrent] = useState(0);
  const words = copy[language];
  const { slides } = buildLifeDeck({ agentName, tenantName, language });
  const slide = slides[current]!;
  const chapter = sections.findLastIndex(id => slides.findIndex(s => s.id === id) <= current);
  const last = current === slides.length - 1;
  return (
    <section className={styles.room} aria-labelledby="life-title">
      <div className={styles.header}>
        <div>
          <span className={styles.eyebrow}>{agentName} · Assistente de IA</span>
          <h2 id="life-title">Term Life e IUL</h2>
          {!open && <p>Prepare a conversa agendada. Explore os slides e as dúvidas do cliente sem abrir a câmera ou iniciar uma chamada.</p>}
        </div>
        <button className={styles.start} type="button" aria-expanded={open}
          onClick={() => { setCurrent(0); setLanguage(initialLanguage); setOpen(!open); }}>
          {open ? words.exit : "Ensaiar apresentação"}
        </button>
      </div>
      {!open && <a className={styles.link} href="/demo/mary">Ver a experiência do cliente com Mary</a>}
      {open && (
        <div lang={languages.find(([id]) => id === language)?.[1]}>
          <div className={styles.toolbar}>
            <span className={styles.eyebrow}>{words.preview}</span>
            <select aria-label="Idioma do ensaio" value={language}
              onChange={(event) => setLanguage(event.target.value as LifeDeckLanguage)}>
              {languages.map(([id, code, label]) => <option key={id} lang={code} value={id}>{label}</option>)}
            </select>
          </div>
          <div className={styles.chapters}>
            {sections.map((id, i) => (
              <button key={id} type="button" aria-pressed={chapter === i}
                onClick={() => setCurrent(slides.findIndex(s => s.id === id))}>{words.actions[i]}</button>
            ))}
          </div>
          <article className={styles.stage} aria-live="polite" aria-atomic="true">
            <div className={styles.track} aria-hidden="true">
              {slides.map((s, i) => <span key={s.id} data-reached={i <= current} />)}
            </div>
            <div className={styles.info}>
              <span>{words.caution}</span><span>{current + 1} / {slides.length}</span>
            </div>
            <h3>{slide.title}</h3>
            <p>{slide.subtitle}</p>
            <ul>{slide.bullets?.map((text,i) => (
              <li key={text}><span aria-hidden="true">0{i+1}</span>{text}</li>
            ))}</ul>
            <aside className={styles.question}>
              <span className={styles.eyebrow}>{current === 0 ? words.prompt : words.cue}</span>
              <p>{current === 0 ? (agentName.trim().toLowerCase() === "mary" ? maryPresentation(language) : LIFE_PRESENTATION[language]).greeting : slide.note}</p>
            </aside>
          </article>
          <div className={styles.controls}>
            <button type="button" disabled={current === 0} onClick={() => setCurrent(current - 1)}>{words.back}</button>
            <button type="button" className={styles.start} onClick={() => setCurrent(last ? 0 : current + 1)}>
              {last ? words.restart : words.next}
            </button>
          </div>
          <h3 className={styles.eyebrow}>{words.checkpoint}</h3>
          {words.questions.map(([question, answer]) => (
            <details key={question}><summary>{question}</summary><p>{answer}</p></details>
          ))}
        </div>
      )}
    </section>
  );
}
