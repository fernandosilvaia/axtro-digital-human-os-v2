import { maryProductReply } from "../brain/mary-products.ts";
import {
  maryObjection, maryPrivateData, maryPrivacyReply, noIntroduction, priceFollowUp,
  priceQuestion, referralOffer, referralText, wantsHuman, humanGuidance,
} from "../brain/mary-scripts.ts";
// Ensaio local. Cada resposta e destino vem deste roteiro, nunca do texto do visitante.
// Os tópicos correspondem à apresentação em português de life-deck.ts.
export type MaryTurn = {
  readonly topic: string;
  readonly speech: string;
  readonly choices: readonly string[];
  readonly ended: boolean;
  readonly slide: string | null;
  readonly offeredIntroduction?: true;
};

const labels = {
  discovery: "Proteger minha família",
  term: "Term Life",
  renewal: "Quando acaba o prazo?",
  iul: "IUL",
  costs: "Custos e piso",
  compare: "Comparar Term Life e IUL",
  review: "Como ler a ilustração?",
  budget: "Cabe no orçamento?",
  existing: "Já tenho seguro",
  quote: "Quero uma cotação",
  next: "Próximo passo",
  questions: "Perguntas para o agente",
  stop: "Encerrar",
};

type Choice = keyof typeof labels;
type Topic = Choice | "open" | "clarify" | "identity" | "think";
type Chapter = "open" | "discovery" | "term" | "renewal" | "iul" | "costs" | "compare" | "review" | "next";

const guide: Record<Topic, readonly [Chapter | null, string, readonly Choice[]]> = {
  open: ["open", "Olá, sou a Mary, assistente de IA. Podemos conversar sobre seguro de vida? Se quiser, escolha o que gostaria de esclarecer. Você pode parar a qualquer momento.", ["discovery", "compare", "stop"]],
  identity: ["open", "Sou a Mary, uma assistente de IA. Posso explicar como os seguros funcionam. Para avaliar o seu caso, procure um agente licenciado. Quer continuar?", ["discovery", "compare", "stop"]],
  discovery: ["discovery", "Pense nas despesas da casa se a sua renda faltasse. Algumas têm data para acabar, outras continuam. Qual ponto você gostaria de explorar primeiro?", ["term", "budget", "existing"]],
  term: ["term", "O Term Life protege por um prazo definido. Em caso de morte coberta nesse período, os beneficiários podem receber a indenização. Em geral, ele não acumula saldo. Quer entender o fim do prazo?", ["renewal", "budget", "next"]],
  renewal: ["renewal", "Ao fim do prazo, a cobertura pode acabar. Se houver renovação, o preço pode subir. Alguns contratos permitem mudar para um seguro permanente dentro de um prazo. Quer comparar as opções?", ["compare", "next", "stop"]],
  iul: ["iul", "O IUL é um seguro de vida universal indexado. Ele pode durar mais, se forem cumpridas as condições da apólice. Os juros dependem de uma fórmula ligada a um índice. Quer ver o que pode reduzir o saldo?", ["costs", "review", "next"]],
  costs: ["costs", "O piso vale para o crédito de juros. Mesmo num ano sem juros, os custos podem reduzir o saldo. Pode ser preciso pagar mais para manter a cobertura. Quer ver como conferir esse risco?", ["review", "budget", "next"]],
  compare: ["compare", "Vamos comparar a mesma proteção pelo mesmo período. No Term Life, observe o fim do prazo e a renovação. No IUL, confira os custos e o que mantém a cobertura ativa. Qual deles quer entender melhor?", ["term", "iul", "next"]],
  review: ["review", "Na ilustração da seguradora, separe as garantias do contrato das projeções. Se os juros forem menores, por quanto tempo os pagamentos previstos manteriam a cobertura?", ["costs", "questions", "next"]],
  budget: ["compare", "Faz sentido olhar além da primeira mensalidade. Pense no que caberia no orçamento mesmo em meses apertados. Não precisa dizer valores aqui. Quer entender o que pode mudar com o tempo?", ["renewal", "costs", "quote"]],
  existing: ["discovery", "Vale partir do que você já tem. Confira até quando a proteção atual vale e quais despesas ela cobriria. Antes de fazer mudanças, revise seu contrato com um agente licenciado. Quer preparar algumas perguntas?", ["questions", "compare", "stop"]],
  quote: ["next", "Para avaliar opções e preços no seu caso, converse com um agente licenciado. O valor depende da cobertura e da análise da seguradora. Evite compartilhar dados pessoais aqui. Quer preparar perguntas para essa conversa?", ["questions", "stop"]],
  think: ["next", "Claro, você pode pensar com calma. Se for útil, anote o que deseja proteger e por quanto tempo. Prefere terminar por aqui ou levar algumas perguntas?", ["stop", "questions"]],
  next: ["next", "Para uma avaliação individual, procure um agente de seguros licenciado. Uma proposta ainda depende de análise. Confira quando a cobertura entraria em vigor. Quer levar algumas perguntas?", ["questions", "stop"]],
  questions: ["next", "Você pode perguntar ao agente licenciado quanto custaria manter a mesma proteção ao longo dos anos, o que pode mudar e em que situações a cobertura terminaria.", ["stop", "review"]],
  clarify: [null, "Não tenho uma resposta segura para essa pergunta neste ensaio. Um agente licenciado pode esclarecer seu caso. Quer escolher outro assunto?", ["compare", "questions", "stop"]],
  stop: [null, "Vamos encerrar por aqui. Obrigada pelo seu tempo.", []],
};

function turn(topic: Topic): MaryTurn {
  const [chapter, speech, options] = guide[topic];
  return { topic, speech, choices: options.map(key => labels[key]), ended: topic === "stop", slide: chapter && "life-" + chapter };
}

function normalize(text: string): string {
  return text.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const choices = new Map((Object.keys(labels) as Choice[]).map(key => [normalize(labels[key]), key]));
const refusal = /\b(?:nao (?:quero|vou querer|desejo|preciso|tenho interesse|tenho tempo|posso|autorizo|aceito|estou interessad[ao]|me interessa|obrigad[ao]|agora)|prefiro nao|sem interesse|desisti|deixa pra la|agora nao|outro dia)\b/;
const end = /\b(?:encerrar|encerre|terminar a conversa|desligue|desliga|tchau|sair|pare|parar(?! de pagar)|chega|cancelar (?:a |o )?(?:conversa|reuniao|atendimento|chamada)|stop|nao (?:me )?(?:liguem?|liga|chame|contate|entre em contato)|(?:retire|tir[ae]|remova) (?:(?:me|meu numero|meu nome) )?da lista)\b/;
const alternative = /^(?:eu )?nao (?:quero|tenho interesse) (?:falar (?:sobre |de )?|em )?(?:o )?(term(?: life)?|iul) (?:mas )?(?:prefiro|quero(?: entender)?|explique|so(?: de)?) (?:o )?(term(?: life)?|iul)$/;

// Perguntas livres só selecionam explicações já revisadas. Sem armazenamento ou ações.
export function maryTurn(input: string, previous?: MaryTurn): MaryTurn {
  const next = localReply(input, previous);
  if (!next.ended && (previous?.offeredIntroduction || next.topic === "introduction")) return { ...next, offeredIntroduction: true };
  return next;
}

function localReply(input: string, previous?: MaryTurn): MaryTurn {
  if (previous?.ended || input.length > 2048) return turn("stop");
  const text = normalize(input);
  if (!text) return turn(previous || input.trim() ? "clarify" : "open");
  if (previous?.topic === "introduction" && /^(?:pular indicacao|nao quero indicar|sem indicacoes)$/.test(text))
    return { ...turn("questions"), topic: "skip", speech: noIntroduction, choices: [labels.compare, labels.questions, labels.stop] };
  if (/^(?:nao|cancelar|terminar|fim|por hoje e so)$/.test(text) || end.test(text)) return turn("stop");
  if (previous?.speech === humanGuidance) return turn("stop");
  if (refusal.test(text)) {
    // Uma alternativa explícita pode substituir só o tema recusado.
    const match = alternative.exec(text);
    if (match && (match[1] === "iul") !== (match[2] === "iul")) {
      return turn(match[2] === "iul" ? "iul" : "term");
    }
    return turn("stop");
  }
  if (maryPrivateData(input)) return { ...turn("clarify"), speech: maryPrivacyReply };
  if (wantsHuman(input)) return { ...turn("next"), speech: humanGuidance, slide: null, choices: [labels.stop] };
  if (previous?.topic === "introduction" && /^(?:sim|sim por favor|pode|quero a mensagem)$/.test(text) && !input.includes("?"))
    return { ...turn("questions"), topic: "message", speech: referralText, choices: [labels.stop, labels.compare] };
  if (/^(?:isso |a conversa )?(?:me )?ajudou(?: muito)?(?: obrigad[oa])?$/.test(text) && !input.includes("?")) {
    if (previous && !previous.offeredIntroduction && ["iul","term","compare","costs","review","product"].includes(previous.topic))
      return { ...turn("questions"), topic: "introduction", speech: referralOffer, choices: ["Quero a mensagem", "Pular indicação", labels.stop] };
    return { ...turn("questions"), topic: "thanks", slide: null, speech: "Que bom que ajudou. Podemos ver outra dúvida ou encerrar por aqui.", choices: [labels.compare, labels.questions, labels.stop] };
  }
  const selected = choices.get(text);
  if (selected) return turn(selected);
  const price = priceFollowUp(previous?.speech ?? "", input);
  if (price) return { ...turn("budget"), topic: "price", speech: price, choices: [labels.compare, labels.questions, labels.stop] };
  if (/\b(?:caro|cara|golpe|nao confio|seguro no brasil|seguro de saude|plano de saude|nao cabe)\b/.test(text)) {
    const reply = maryObjection(input);
    if (reply === priceQuestion) return { ...turn("budget"), speech: reply, choices: ["Vi no anúncio", "Pesa no orçamento", labels.stop] };
    if (reply) return { ...turn("discovery"), speech: reply };
  }
  if (/\b(?:whole life|annuity|anuidade|veteran[oa]s?|va|despesas finais|final expense|beneficios? em vida|living benefits?|hipoteca|mortgage protection|emprestimo|cap|taxa de participacao)\b/.test(text)) {
    const reply = maryProductReply(input);
    if (reply) return { ...turn("compare"), topic: "product", slide: null, speech: reply, choices: [labels.compare, labels.questions, labels.stop] };
  }
  if (/\b(?:quem e voce|voce e|humana|robo|ia|seu nome)\b/.test(text)) return turn("identity");
  if (/\b(?:pensar melhor|decidir depois|(?:conversar|falar) com (?:meu|minha)|(?:vou|preciso|quero) pensar)\b/.test(text)) return turn("think");
  if (/\b(?:cotacao|preco|quanto (?:custa|vou pagar|pago|fica)|pra mim|para mim|melhor|recomenda\w*|contratar|aprova\w*|saude|doenca|imposto\w*|comprar)\b/.test(text)) return turn("quote");
  if (/\b(?:agente|humano|corretor\w*|atendente|especialista|falar com (?:alguem|uma pessoa)|agenda\w*|marcar|reuniao|proxim\w* passo\w*)\b/.test(text)) return turn("next");
  if (/\b(?:ja tenho|meu seguro|minha apolice|trocar|substituir|cancelar)\b/.test(text)) return turn("existing");
  if (/\b(?:car[oa]|orcamento|mensalidade|apertado|nao cabe|nao consigo pagar)\b/.test(text)) return turn("budget");
  if (/\b(?:compar\w*|diferenca\w*|os dois|ambos)\b/.test(text) || (/\bterm\b/.test(text) && /\biul\b/.test(text))) return turn("compare");
  if (/\b(?:ilustracao|projec\w*|simulacao)\b/.test(text)) return turn("review");
  if (/\b(?:renov\w*|conversao|converter|termina|acaba\w*|venc\w*|fim do prazo)\b/.test(text)) return turn("renewal");
  if (/\b(?:piso|custos?|taxas?|cobrancas?|risco|juros|rende\w*|rendimento|perd\w*|saldo|garanti\w*|parar de pagar)\b/.test(text)) return turn("costs");
  if (/\b(?:iul|indexad[ao]|universal|permanente)\b/.test(text)) return turn("iul");
  if (/\b(?:term|temporario|prazo|hipoteca|financiamento)\b/.test(text)) return turn("term");
  if (/\b(?:familia|filh[oa]s?|casa|proteger|renda|dependentes|despesas)\b/.test(text)) return turn("discovery");
  if (/^(?:sim |claro )?(?:sim|claro|ok|pode|pode comecar|vamos|continuar|entendi)$/.test(text)) {
    if (!previous || previous.topic === "open" || previous.topic === "identity") return turn("discovery");
    if (previous.topic === "term" || previous.topic === "budget") return turn("renewal");
    if (previous.topic === "discovery" || previous.topic === "renewal") return turn("compare");
    if (previous.topic === "iul") return turn("costs");
    if (previous.topic === "costs") return turn("review");
    if (previous.topic === "questions") return turn("stop");
    return turn("questions");
  }
  return turn("clarify");
}
