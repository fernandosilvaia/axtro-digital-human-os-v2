// Raven 1 provides a rolling description, not a timestamped frame. Its only
// allowed effect is a short conversational pause. Never give the model the text.
export type MaryCue = Readonly<{
  source: "tavus_camera";
  purpose: "conversational_pacing";
  privacy: "ephemeral";
  detector: "mary-raven1-v1";
  evidence: "raised_hand" | "furrowed_brow" | "leaned_back" | "head_shake";
  confidence: "limited";
  observedAt: number;
  expiresAt: number;
}>;

const markers = new Map<string, MaryCue["evidence"]>([
  ["raised_hand", "raised_hand"], ["hand raised", "raised_hand"], ["the user raised their hand", "raised_hand"],
  ["furrowed_brow", "furrowed_brow"], ["furrowed brow", "furrowed_brow"],
  ["leaned_back", "leaned_back"], ["the user leaned back", "leaned_back"],
  ["head_shake", "head_shake"], ["the user shook their head", "head_shake"],
]);

export function maryVisualWithdrawal(text: string): boolean {
  const words = text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return /\b(?:sem camera|so (?:pela )?voz|(?:apenas|so) (?:o )?audio|audio only|solo audio|stop (?:watching|looking at|analy[sz]ing) me|revogo (?:o |meu )?consentimento|sin camara|no quiero (?:camara|ser observad[oa]|analisis))\b/.test(words)
    || (/\b(?:nao (?:quero|autorizo|permito|consinto|analise|observe|use|olhe|aceito)|pare|parar|deslig\w*|revog\w*|retir\w*|desativ\w*|deja|apaga|stop|disable|turn off|don t|do not|withdraw)\b/.test(words)
      && /\b(?:camera|camara|gestos?|expressao|expressoes|rosto|imagem|visua\w*|comportamental|analis\w*|observ\w*|face|watch\w*|expressions?|behaviou?ral|video|analisis)\b/.test(words));
}

// Keep boundaries inside a single participant turn, even when STT sends fragments.
export function withdrewInHistory(history: readonly { role: string; content: string }[]): boolean {
  let previous = "";
  for (const turn of history) {
    if (turn.role !== "user") { previous = ""; continue; }
    if (maryVisualWithdrawal(turn.content) || maryVisualWithdrawal(previous + " " + turn.content.slice(0, 120))) return true;
    previous = (previous + " " + turn.content).slice(-120);
  }
  return false;
}

// Called only for an authenticated pilot after a current consent check.
// Require one camera observation immediately before the spoken turn.
// Neither screen contents, summaries, tool outputs nor participant tags count.
export function maryCue(raw: unknown, receivedAt: number, now: number): MaryCue | null {
  if (!Array.isArray(raw) || !Number.isFinite(receivedAt) || !Number.isFinite(now)
      || receivedAt > now || now - receivedAt >= 3000 || raw.at(-1)?.role !== "user") return null;
  const system = raw.at(-2);
  if (system?.role !== "system" || typeof system.content !== "string") return null;
  // A Raven-1 observation can bundle three tags. Match the complete envelope,
  // discarding siblings and refusing nested markup or multiple camera results.
  const latest = system.content.trim().match(/^<user_appearance>\s*([a-z_ ]{1,48})[.]?\s*<\/user_appearance>(?:\s*<user_emotions>[^<]*<\/user_emotions>)?(?:\s*<user_screen>[^<]*<\/user_screen>)?$/i);
  const prior = raw.at(-3);
  if (prior?.role === "system" && typeof prior.content === "string" && /<user_appearance>/i.test(prior.content)) return null;
  const evidence = markers.get(latest?.[1]?.trim().toLowerCase() ?? "");
  if (!evidence) return null;
  // A repeated rolling observation is not a new gesture.
  for (const message of raw.slice(0, -2)) {
    if (message?.role !== "system" || typeof message.content !== "string") continue;
    for (const match of message.content.matchAll(/<user_appearance>\s*([a-z_ ]{1,48})[.]?\s*<\/user_appearance>/gi)) {
      if (markers.get(match[1]?.trim().toLowerCase() ?? "") === evidence) return null;
    }
  }
  return { source: "tavus_camera", purpose: "conversational_pacing", privacy: "ephemeral",
    detector: "mary-raven1-v1", evidence, confidence: "limited", observedAt: receivedAt, expiresAt: receivedAt + 3000 };
}

export function maryPacingReply(cue: MaryCue): string {
  switch (cue.evidence) {
    case "raised_hand": return "Pode falar, estou ouvindo.";
    case "head_shake": return "Vamos com calma. Tem algo que você gostaria de corrigir?";
    case "furrowed_brow": return "Quer que eu explique essa parte de outro jeito?";
    case "leaned_back": return "Prefere uma pausa ou quer continuar?";
  }
}
