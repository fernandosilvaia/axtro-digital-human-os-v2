"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const LINES = [
  { speaker: "Raissa", text: "O valor passou do orçamento ou você esperava mais pelo preço?" },
  { speaker: "Cliente", text: "Cabe no orçamento. Só não sei se vou usar tudo isso." },
  { speaker: "Raissa", text: "Qual parte da sua rotina você mais gostaria de simplificar?" },
] as const;

export function Studio({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const [index, select] = useState(0);
  const line = LINES[index]!;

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
    <div ref={stage} className="studio">
      <figure className="studio-plane" aria-label="Exemplo de conversa sobre preço">
        <div className="studio-photo">{children}</div>
        <span className="studio-badge"><i aria-hidden="true" /> Raissa · IA</span>
        <figcaption className="studio-scene">
          <div className="studio-rail">
            <span>Exemplo de conversa</span>
            <span aria-hidden="true">{LINES.map((item,i) => <i key={item.text} data-active={i === index} />)}</span>
          </div>
          <div className="studio-dialogue">
            <div aria-live="polite" aria-atomic="true">
              <b>{line.speaker}</b>
              <p key={index}>
                {line.text.split(" ").map((word, i) => (
                  <span key={i} style={{ "--i":i } as CSSProperties}>{word}{" "}</span>
                ))}
              </p>
            </div>
            <button type="button" aria-label={index === LINES.length - 1 ? "Reiniciar conversa de exemplo" : "Próxima fala do exemplo"}
              onClick={() => select((index + 1) % LINES.length)}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d={index === LINES.length - 1 ? "M6 4v6h6M6 10a8 8 0 1 1-1 6" : "M3 12h17m-7-7 7 7-7 7"} />
              </svg>
            </button>
          </div>
        </figcaption>
      </figure>
    </div>
  );
}
