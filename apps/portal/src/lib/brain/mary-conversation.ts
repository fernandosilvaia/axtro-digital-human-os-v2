import {
  maryKey as key, maryPrivateData, maryPrivacyReply, maryObjection, referralOffer,
  referralText, priceFollowUp, sustainableBudget, noIntroduction, wantsHuman, humanGuidance,
} from "./mary-scripts.ts";
import type { BrainTurn } from "./chat-completion-core.ts";
import { explainLifeChoice, lifeStopReply, maryReviewReply } from "./life-insurance.ts";
import { maryProductReply } from "./mary-products.ts";
import { maryPacingReply, type MaryCue } from "./mary-perception.ts";

const yes = /^(?:sim|isso|isso mesmo|exato|correto|sim e isso|sim e isso mesmo|esta certo)$/;
const permission = /^(?:sim|sim por favor|pode|pode sim|sim pode|pode explicar|sim pode explicar|quero sim)$/;
const goal = /\b(?:filh[oa]s?|familia|casa|hipoteca|renda|faculdade|educacao|dependentes|despesas|protecao|financiamento|funeral)\b/;
const horizon = /\b(?:\d{1,2} anos|ate (?:o|a|meu|minha|os|as|terminar|quitar)|longo prazo|vida toda|toda a vida|prazo definido|permanente)\b/;
const gap = /\b(?:falt\w*|preocup\w*|descobert\w*|lacuna|dificuldade|sem seguro|sem protecao|nao cobre|nao daria|nao tenho seguro)\b/;
const impact = /\b(?:teria|teriam|ficaria|ficariam|precisaria|perderia|nao conseguiria|afetaria|dependeria)\b/;
const benefit = /\b(?:poderia|poderiam|tranquil\w*|alivio|seguranca|quero garantir|quero manter|objetivo seria)\b/;
const pause = /\b(?:prefiro parar|vamos parar|por hoje chega|deixa pra la|nao quero (?:avancar|decidir|fechar|comprar|contratar)|agora nao|sem interesse|nao (?:estou )?pront[oa]|(?:vou|preciso|quero|prefiro) (?:de um tempo|pensar|uma pausa|pausar)|mais tarde|outro dia|nao e (?:uma )?boa hora)\b/;
const family = /\b(?:conversar|falar|ver|decidir) com (?:a |o |minha |meu )?(?:familia|marido|esposa|parceir[oa]|companheir[oa])\b/;
const satisfied = /^(?:sim |obrigad[oa] )?(?:a conversa |a explicacao |isso |voce )?(?:me )?(?:ajudou(?: muito| bastante)?|esclareceu (?:muito|tudo|minhas duvidas)|foi (?:muito )?util|tirou (?:todas )?minhas duvidas)(?: obrigad[oa])?$/;
const reviewPermission = "Ficou claro o que você quer proteger. Quer que eu explique como pedir uma revisão com um agente licenciado?";
const teachBack = "Para eu saber se expliquei bem, qual diferença entre as opções faz mais sentido para a sua situação?";
const clarifyReview = "Antes de seguir, qual é a prioridade que você quer proteger?";
const internalReview = "Este é um teste interno. A cotação e a contratação precisam de um agente licenciado. Nenhum pedido foi enviado.";
const summaries = [
  [/\b(?:hipoteca|financiamento|prestacao da casa)\b/, "Se entendi bem, sua prioridade é manter a casa protegida pelo prazo do financiamento. É isso mesmo?"],
  [/\b(?:filh[oa]s?|faculdade|educacao)\b/, "Pelo que entendi, o principal é manter o sustento dos filhos enquanto dependem de você. Entendi bem?"],
  [/\b(?:funeral|despesas finais)\b/, "Então a prioridade é ajudar com as despesas finais. É isso mesmo?"],
  [/\b(?:renda|familia|dependentes)\b/, "Sua prioridade é manter as despesas da família cobertas. Entendi bem?"],
] as const;
const discovery = {
  house: "Vamos começar pela casa. Por quanto tempo ainda existe essa obrigação?",
  family: "Vamos pensar na rotina da família. Por quanto tempo ela dependeria dessa proteção?",
  gap: "Pensando nesse prazo, o que a proteção atual deixaria de cobrir, se faltar algo?",
  impact: "Se estiver à vontade, como essa diferença afetaria o dia a dia da família?",
  value: "Entendi. O que você gostaria de manter na rotina de casa se essa despesa estivesse coberta?",
  explain: "Podemos comparar a duração da cobertura e o custo para mantê-la. Quer entender a diferença entre Term Life e IUL?",
} as const;

function discoveryReply(q: string, previous: string, speech: string): string | null {
  if (speech.includes("?") || /\b(?:mas|talvez|duvida|nao quero|nao sei|quanto|como|qual|explica\w*)\b/.test(q)) return null;
  if (previous === discovery.explain && permission.test(q))
    return "O Term Life cobre um prazo definido e a renovação pode ficar mais cara. O IUL pode durar mais, mas a cobertura pode acabar se o saldo não cobrir os custos. Qual ponto gostaria de comparar melhor?";
  if (previous === discovery.gap && /^(?:nada|esta tudo coberto|ja esta coberto|nao falta nada)$/.test(q))
    return "Que bom que a proteção atual atende ao que você precisa. Não precisamos avançar.";
  if ((previous === discovery.family || previous === discovery.house) && horizon.test(q)) return discovery.gap;
  if (previous === discovery.gap && gap.test(q)) return impact.test(q) ? discovery.value : discovery.impact;
  if (previous === discovery.impact && impact.test(q)) return discovery.value;
  if (previous === discovery.value && (benefit.test(q) || goal.test(q))) return discovery.explain;
  if (/\b(?:quero proteger|preciso proteger|me preocupa|minha prioridade e)\b/.test(q) && goal.test(q)
      && !/\b(?:nao|ja tenho|term|iul)\b/.test(q)) {
    const prompt = horizon.test(q) ? discovery.gap : /\b(?:casa|hipoteca|financiamento)\b/.test(q) ? discovery.house : discovery.family;
    if (prompt !== previous) return prompt;
  }
  return null;
}

const stages = {
  listen: "Retome o motivo do contato. Pergunte o que a pessoa quer esclarecer, se ainda não contou.",
  situation: "Explore por quanto tempo importa proteger o que ela citou. Evite pedir números ou dados pessoais.",
  problem: "Pergunte o que já está protegido e o que ainda preocupa, sem pressupor uma falta.",
  implication: "Com permissão, explore que despesa mudaria se a lacuna continuasse. Não dramatize perdas.",
  value: "Pergunte o que a pessoa gostaria de manter na rotina da família. Deixe que ela dê o valor.",
  reflect: "Resuma só o que a pessoa disse. Confirme se entendeu, acolha correções. Não convide para comprar.",
  explain: "Responda primeiro à pergunta. Ligue uma característica à necessidade declarada e explique uma limitação.",
} as const;
export type MaryStage = keyof typeof stages;

export function maryCoachingStage(turns: readonly string[]): MaryStage {
  const recent = turns.slice(-8).map(key);
  const last = recent.at(-1) ?? "";
  if (/\b(?:como|por que|qual|posso|entender|explique|duvida)\b/.test(last)) return "explain";
  if (!recent.some(t => goal.test(t))) return "listen";
  if (!recent.some(t => horizon.test(t))) return "situation";
  if (!recent.some(t => gap.test(t))) return "problem";
  if (!recent.some(t => impact.test(t))) return "implication";
  if (!recent.some(t => benefit.test(t))) return "value";
  return "reflect";
}

// Only constant instructions cross into the privileged prompt. No observations,
// transcript, provider text, product quotes or dynamic customer fields.
export function maryStagePrompt(stage: MaryStage): string {
  return [
    "Conversa consultiva da Billion. Escute, acolha, reformule a dúvida e confira o entendimento. Uma pergunta curta, depois espere.",
    "Use as palavras da pessoa, não repita pergunta respondida. Respeite pausas e mudanças de tema. Não use medo, pressão ou histórias inventadas.",
    "Explore situação, lacuna, efeito e resultado desejado apenas se fizer sentido. Antes de apresentar, espelhe a prioridade nas palavras dela e aceite correções.",
    "Ao explicar, ligue o que o produto faz à prioridade declarada e mostre um limite. Em vez de perguntar se entendeu tudo, confira um ponto com um exemplo simples.",
    "Se houver abalo emocional relatado, dê espaço para uma pausa ou para falar com uma pessoa. Não diagnostique. Não use tom, aparência ou silêncio para decidir que é hora de vender.",
    "Sem leitura de intenções, dados sensíveis, pedido de indicação, convite para avançar ou contratar. A revisão é tratada separadamente.",
    stages[stage],
  ].join(" ");
}

export function unsafeMaryProgression(reply: string): boolean {
  const text = key(reply);
  return (reply.match(/\?/g)?.length ?? 0) > 1
    || maryPrivateData(reply)
    || /\b(?:bracos cruzados|cruzou os bracos|sua postura|suas sobrancelhas|sua mao|sua cabeca|mao no queixo|se inclinou|voce (?:parece|esta) (?:fechad[oa]|na defensiva|resistente))\b/.test(text)
    || /\b(?:compre|contrate|assinar|a sua melhor opcao|sua melhor opcao|aceita (?:fechar|seguir)|vamos (?:marcar|assinar|comecar a proposta)|diga (?:os nomes|quem)|sua linguagem corporal|seu gesto|pelo seu tom|te vejo|estou vendo voce|pela sua expressao|olhando para voce|pelo seu sorriso)\b/.test(text)
    || /\b(?:posso (?:seguir|avancar|iniciar|prosseguir)|dar entrada|iniciar a proposta|assine|prosseguir|enviar a proposta|podemos (?:avancar|seguir|contratar|fechar|iniciar)|fechamos|vamos fechar|hora de fechar|pront[oa] para|vamos (?:avancar|seguir|contratar)|quer (?:seguir|avancar|contratar|pedir|comprar|fechar|falar com)|pedir revisao|me (?:passe|diga|envie)|indique|indicacao|quem (?:mais |voce )?conhece|telefone|whatsapp|seu sorriso|sua expressao|seu rosto|seu olhar|pela (?:camera|postura)|percebi que voce|voce (?:parece|esta) (?:interessad[oa]|conectad[oa]|insegur[oa]|confus[oa])|ready to (?:buy|proceed)|let s (?:move forward|apply)|list[oa] para comprar)\b/.test(text);
}

export function maryConversationReply(history: readonly BrainTurn[], speech: string, pilot: boolean, cue: MaryCue | null): string | null {
  const q = key(speech);
  const last = history.at(-1);
  const previous = last?.role === "assistant" ? last.content : "";
  const earlier = history.filter(t => t.role === "user").map(t => t.content);
  if (/^(?:so )?um momento(?: por favor)?$/.test(q)) return "Claro, sem pressa.";
  if (pause.test(q)) return "Claro. Vamos pausar por aqui, sem compromisso.";
  if (family.test(q)) return "Faz sentido decidir em família. Vocês podem conversar com calma sobre o prazo e o que caberia no orçamento.";
  if (/\b(?:perdi (?:meu|minha)|estou de luto|faleceu|morreu ontem|estou chorando|estou muito abalad[oa])\b/.test(q))
    return "Sinto muito pelo que você está passando. Podemos fazer uma pausa ou encerrar aqui, como preferir.";
  if (/\b(?:nao quero indicar|prefiro nao indicar|sem indicacoes|nao vou indicar|nao quero compartilhar)\b/.test(q))
    return noIntroduction;
  if (maryPrivateData(speech)) return maryPrivacyReply;
  if (history.some(turn => turn.role === "assistant" && turn.content === humanGuidance))
    return lifeStopReply("portuguese");
  if (wantsHuman(speech)) return humanGuidance;

  const understood = yes.test(q) && !speech.includes("?");
  const authorized = permission.test(q) && !speech.includes("?");
  if (previous === referralOffer && (authorized || (q === "quero a mensagem" && !speech.includes("?")))
      && history.at(-2)?.role === "user" && satisfied.test(key(earlier.at(-1) ?? ""))) return referralText;
  if (/\b(?:nao entendi|estou confus[oa]|tenho duvidas?|ainda nao sei|nao tenho certeza|nao sei se)\b/.test(q))
    return maryProductReply(speech) ?? "Vamos por partes. Qual ponto você gostaria que eu explicasse com um exemplo?";
  const choice = explainLifeChoice(speech, earlier, "portuguese");
  if (choice) return choice;
  const concern = priceFollowUp(previous, speech) ?? maryObjection(speech);
  if (concern) return concern;

  if (/^(?:quero |preciso )?(?:entender |saber )?(?:mais )?(?:sobre )?(?:o )?(?:orcamento|mensalidade|o que cabe no bolso|pesaria no orcamento|pesa no orcamento|nao cabe no orcamento)$/.test(q))
    return sustainableBudget;
  if (previous === sustainableBudget && authorized) return maryProductReply("Compare Term Life e IUL");
  if (pilot && cue && /^(?:sim|ok|aham|hum|hmm|certo|entendi|pois e|ta|e)$/.test(q)) {
    const pacing = maryPacingReply(cue, previous);
    if (pacing) return pacing;
  }
  const review = maryReviewReply(speech, "portuguese");
  if (review && pilot) return internalReview;
  // A short assent counts only after our exact confirmation sequence. Verify
  // the goal came from the participant, not an invented assistant summary.
  function confirmedAt(index: number): boolean {
    const summary = history[index];
    if (summary?.role !== "assistant") return false;
    const source = history[index - 1];
    return source?.role === "user" && summaries.some(([match, text]) => text === summary.content && match.test(key(source.content)));
  }
  const askedReview = (index: number) => {
    const request = history[index - 3];
    return history[index - 2]?.role === "assistant" && history[index - 2]?.content === clarifyReview
      && request?.role === "user" && !!maryReviewReply(request.content, "portuguese");
  };
  if (understood && confirmedAt(history.length - 1)) {
    if (!askedReview(history.length - 1)) return teachBack;
    return pilot ? internalReview : reviewPermission;
  }
  const confirmation = history.at(-2);
  if (previous === reviewPermission && confirmedAt(history.length - 3) && askedReview(history.length - 3)
      && confirmation?.role === "user" && yes.test(key(confirmation.content)) && !confirmation.content.includes("?")
      && (authorized || (q === "quero a revisao" && !speech.includes("?"))))
    return pilot ? internalReview : maryReviewReply("Quero falar com um agente", "portuguese");
  const product = maryProductReply(speech);
  if (product) return product;
  if (confirmedAt(history.length - 1)) return "O que ajustamos nesse resumo para refletir melhor a sua prioridade?";
  if (previous === reviewPermission) return "Sem pressa. O que ainda gostaria de entender antes de decidir?";
  if (previous === referralOffer) return "Tudo bem. A indicação é opcional.";
  if (review) return clarifyReview;

  if (satisfied.test(q) && !speech.includes("?")) {
    const helped = last?.role === "assistant" && /\b(?:term life|iul|apolice|beneficio|seguro|seguradora)\b/.test(key(previous))
      && earlier.some(t => goal.test(key(t)) || /\b(?:term|iul|seguro)\b/.test(key(t)));
    const declined = earlier.some(t => /\b(?:indicar|contato|compartilhar|indicacoes|indicacao)\b/.test(key(t)) || pause.test(key(t)));
    return helped && !declined && !history.some(t => t.role === "assistant" && t.content === referralOffer)
      ? referralOffer : "Que bom que ajudou. Obrigada por conversar comigo.";
  }

  if (/\b(?:nenhuma duvida|sem duvidas|entendi|ficou claro|quero seguir|quero avancar|quero uma cotacao|quero contratar)\b/.test(q)
      && !/\b(?:nao|mas|se|talvez|ainda|porem|ou)\b/.test(q) && !speech.includes("?")) {
    const summary = summaries.find(([match]) => match.test(q));
    if (summary) return summary[1];
  }
  if (previous === clarifyReview && understood) return "O que você quer proteger com o seguro?";
  if (previous === clarifyReview && !/\b(?:nao|mas|se|talvez|duvida|ou)\b/.test(q) && !speech.includes("?")) {
    const summary = summaries.find(([match]) => match.test(q));
    if (summary) return summary[1];
  }
  return discoveryReply(q, previous, speech);
}

// No free-form input is interpolated into the response. The internal video
// rehearsal can be run with no retrieval, generative model, tools or camera cues.
export function guidedMaryReply(history: readonly BrainTurn[], speech: string): string {
  const normal = maryConversationReply(history, speech, true, null);
  if (normal) return normal;
  const q = key(speech).replace(/\bi u l\b/g, "iul").replace(/\b(?:termo|term) (?:laif|life)\b/g, "term life");
  const last = key(history.findLast(t => t.role === "assistant")?.content ?? "");
  const prior = key(history.findLast(t => t.role === "user")?.content ?? "");
  if (/\b(?:humana|robo|quem e voce|o que voce faz|o que voce e|inteligencia artificial)\b/.test(q))
    return "Sou a Mary, assistente de inteligência artificial da Billion Insurance Group. Neste teste guiado, explico as diferenças entre Term Life e IUL.";
  if (/\b(?:quanto custa|quanto vou pagar|qual o valor|qual o preco|cotacao|imposto|isento|aprovacao|elegivel|doenca|saude|qual devo|melhor para mim|recomenda)\b/.test(q))
    return "Essa resposta depende do seu caso e de uma análise com um agente licenciado. Neste teste posso explicar o que comparar no prazo e nos custos. Quer um exemplo?";
  if (/\b(?:os dois|ambos|comparar|compare|diferenca|diferencas|duas opcoes)\b/.test(q)
      || (/\bterm\b/.test(q) && /\biul\b/.test(q)))
    return maryProductReply("Compare Term Life e IUL")!;
  const subject = /\biul\b/.test(q) ? "IUL" : /\b(?:term|temporario)\b/.test(q) ? "Term Life" : null;
  if (subject) return maryProductReply("Explique " + subject + " " + q) ?? maryProductReply("Explique " + subject)!;
  if (/\b(?:exemplo|na pratica|uma situacao)\b/.test(q) || (permission.test(q) && /\bexemplo\b/.test(last)))
    return "Imagine que faltam quinze anos para quitar a casa. A família pode comparar uma proteção por esse prazo com uma que continue depois dele. O que ainda precisaria de proteção depois da quitação?";
  if (/\b(?:renovar|renovacao|quando acaba|fim do prazo|converter|conversao|vence)\b/.test(q))
    return maryProductReply("Explique a renovação do Term Life")!;
  if (/\b(?:piso|teto|taxa de participacao|indice|juros|saldo|emprestimo|rendimento|ilustracao|se eu parar de pagar)\b/.test(q)
      && /\biul\b/.test(last+" "+prior))
    return maryProductReply("Explique IUL " + q) ?? maryProductReply("Explique os juros e o piso do IUL")!;
  if (/\b(?:prazo|anos|hipoteca|financiamento|casa|filhos|familia|renda)\b/.test(q))
    return "Para comparar os prazos, pense em quando essa despesa deve acabar. A proteção faria falta também depois dessa data?";
  if (/^(?:oi|ola|bom dia|boa tarde|boa noite|tudo bem|oi mary|ola mary|me ouve|esta me ouvindo|sim|pode|vamos|pode comecar|quero saber mais)\b/.test(q))
    return /\b(?:diferenca|comparar|qual voce)\b/.test(last) ? maryProductReply("Compare Term Life e IUL")!
      : "Vamos começar pelo que importa para você. Quer entender o Term Life, o IUL ou comparar os dois?";
  if (/\b(?:obrigad[ao]|valeu|era isso)\b/.test(q)) return "Por nada. Obrigada por conversar comigo!";
  return "Essa pergunta foge do meu roteiro de teste. Posso comparar os dois seguros ou explicar o que acontece no fim do prazo. O que prefere?";
}
