import { buildLifeDeck } from "./life-deck.ts";

export const billionSlides = buildLifeDeck({
  agentName: "Mary", tenantName: "Billion Insurance Group", language: "portuguese",
}).slides;

function topic(speech: string) {
  const text = speech.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase()
    .replace(/\bi[\s.-]*u[\s.-]*l\b/g, "iul").replace(/[^a-z0-9]+/g, " ");
  if (/\b(?:encerrar por aqui|end the call|lo dejamos aqui|we can stop here)\b/.test(text)) return "closed";
  if (/\b(?:ilustracao|ilustracion|illustration|projecoes|projections)\b/.test(text)) return "review";
  const term = /\b(?:term|temporario|a plazo)\b/.test(text);
  const iul = /\b(?:iul|indexad[oa]|indexed universal)\b/.test(text);
  if (term && iul) return "compare";
  // An introduction may end with a question previewing fees. Keep the definition visible.
  if (/\b(?:seguro (?:de )?(?:vida )?universal indexad[ao]|indexed universal life insurance)\b/.test(text)) return "iul";
  if (/\b(?:piso|floor|credito de juros|perder a cobertura|reduzir o saldo|lapse|interest credits|cargos)\b/.test(text)) return "costs";
  if (/\b(?:renovacao|renovar|converter|renewal|conversion|renovacion)\b/.test(text)) return "renewal";
  if (iul) return "iul";
  if (term) return "term";
  if (/\b(?:agente licenciado|agente autorizado|licensed agent|proximo passo)\b/.test(text)) return "next";
  if (/\b(?:proteger|familia|renda|despesas|orcamento|protect|family|income|gastos|ingresos)\b/.test(text)) return "discovery";
  return null;
}

// CVI events only select local teaching material. Never retain speech, render provider text or invoke actions.
export function followLifePresentation(conversationId: string) {
  let lastSeq = -1;
  let lastTurn = -1;
  let stopped = false;
  return (event: unknown) => {
    if (stopped || !event || typeof event !== "object") return null;
    const msg = event as Record<string, unknown>;
    const props = msg.properties as Record<string, unknown> | undefined;
    if (msg.message_type !== "conversation" || msg.event_type !== "conversation.utterance"
      || msg.conversation_id !== conversationId || !props || (props.role !== "user" && props.role !== "pal")
      || typeof msg.seq !== "number" || !Number.isSafeInteger(msg.seq) || msg.seq <= lastSeq
      || typeof props.speech !== "string" || props.speech.length > 4000 || !props.speech.trim()) return null;
    if (msg.turn_idx !== undefined) {
      if (typeof msg.turn_idx !== "number" || !Number.isSafeInteger(msg.turn_idx) || msg.turn_idx < 0 || msg.turn_idx < lastTurn) return null;
      lastTurn = msg.turn_idx;
    }
    lastSeq = msg.seq;
    if (props.role !== "pal") return null;
    const key = topic(props.speech);
    if (key === "closed") { stopped = true; return "closed"; }
    return billionSlides.find(slide => slide.id === "life-" + key)?.id ?? null;
  };
}
