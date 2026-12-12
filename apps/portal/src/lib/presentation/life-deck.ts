import type { Deck, DeckSlide } from "./deck";

export type LifeDeckLanguage = "portuguese" | "english" | "spanish";
type Topic = "open" | "discovery" | "term" | "renewal" | "iul" | "costs" | "compare" | "review" | "next";

function slide(topic: Topic, title: string, subtitle: string, bullets: [string, string, ...string[]], note: string): DeckSlide {
  return {
    id: "life-" + topic,
    kind: topic === "open" ? "cover" : topic === "next" ? "next" : "frame",
    title, subtitle, bullets, note,
  };
}

// Abertura fixa, sem nomes ou texto livre de cadastro. A identificação visual
// e os consentimentos da sala continuam exigidos pela admissão do servidor.
export const LIFE_PRESENTATION = {
  portuguese: {
    greeting: "Olá, sou uma assistente de IA. Posso explicar seguros de vida e você pode parar quando quiser. Prefere falar de Term Life, de IUL ou comparar os dois?",
    context: "Apresentação educativa de seguro de vida. A pessoa já está nesta conversa. Sem novo agendamento por padrão. Uma pergunta por vez. Term Life tem prazo e a renovação pode custar mais. No IUL o piso de juros não impede queda do saldo após custos ou perda de cobertura. Ilustrações incluem hipóteses. Opções pessoais e cotações ficam com um agente licenciado. Sem promessas de aprovação, retorno ou cobertura.",
  },
  english: {
    greeting: "Hi, I’m an AI assistant. I can explain life insurance, and we can stop at any time. Would you like to discuss Term Life, IUL or compare both?",
    context: "Educational life insurance presentation. The participant is here for this conversation. No new appointment by default. One question at a time. Term Life ends after a set period and renewal may cost more. With IUL, a crediting floor does not prevent charges from reducing cash value or a policy from lapsing. Illustrations include assumptions. Personal options and quotes require a licensed agent. No promises of approval, returns or coverage.",
  },
  spanish: {
    greeting: "Hola, soy una asistente de IA. Puedo explicar los seguros de vida y podemos parar cuando quiera. ¿Prefiere hablar de Term Life, de IUL o comparar ambos?",
    context: "Presentación educativa de seguros de vida. La persona ya está en esta conversación. Sin nueva cita por defecto. Una pregunta a la vez. Term Life tiene un plazo y renovar puede costar más. En IUL, el mínimo de acreditación no evita que los cargos reduzcan el saldo o que la póliza caduque. Las ilustraciones incluyen supuestos. Las opciones personales y cotizaciones corresponden a un agente con licencia. Sin promesas de aprobación, rendimiento o cobertura.",
  },
} as const;

// Identidade da apresentação agendada. O perfil nunca imita uma pessoa real.
export function maryPresentation(language: LifeDeckLanguage) {
  const greeting = {
    portuguese: "Oi, eu sou a Mary, assistente de IA. Obrigada por reservar esse tempo. Você pode parar quando quiser. O que gostaria de entender sobre a proteção da sua família?",
    english: "Hi, I’m Mary, an AI assistant. Thanks for making time. We can stop whenever you like. What would you like to understand about protecting your family?",
    spanish: "Hola, soy Mary, una asistente de IA. Gracias por su tiempo. Puede parar cuando quiera. ¿Qué le gustaría entender sobre la protección de su familia?",
  }[language];
  const style = {
    portuguese: "Mary, faça uma pergunta de cada vez e ouça. Reflita o objetivo antes de explicar. Se houver objeção de preço, pergunte se a dúvida é manter os pagamentos ou entender o custo. Resuma dúvidas para levar a um agente licenciado. Não solicite dados de contato, médicos ou bancários. Respeite imediatamente uma recusa.",
    english: "Mary, ask one question at a time and listen. Reflect the goal first. If cost comes up, distinguish affordability from how the charges work. Recap questions for a licensed agent. Never request contact, medical or financial account details. Honor a refusal immediately.",
    spanish: "Mary, haga una pregunta a la vez y escuche. Resuma el objetivo. Si surge el precio, aclare si la duda es sobre mantener los pagos o entender los cargos. Resuma preguntas para un agente con licencia. No pida datos de contacto, médicos o bancarios. Respete de inmediato cualquier negativa.",
  }[language];
  return { greeting, context: LIFE_PRESENTATION[language].context + " " + style };
}

// Only the server-pinned appointment can use this brand. Other Mary agents retain their own identity.
export function billionLifePresentation() {
  return {
    greeting: "Oi, eu sou a Mary, assistente de IA da Billion Insurance Group. Podemos parar quando quiser. O que você gostaria de proteger com esse seguro?",
    context: maryPresentation("portuguese").context + " Atendimento agendado da Billion Insurance Group. Já se apresentou. Escute a prioridade e confirme o que entendeu antes de explicar. Se houver ruído, peça para repetir só a parte perdida. O cliente pode acompanhar os temas ao lado do vídeo. Não afirme que está vendo a tela dele.",
  };
}

// Conteúdo educativo dos EUA. Referências de consumo em TDI Life Insurance
// Guide, NCUA Typical Life Insurance e NAIC Life Insurance Illustrations.
// Os nomes pertencem à tela. Nunca entram nas instruções da persona.
export function buildLifeDeck({ agentName, tenantName, language }: {
  readonly agentName: string;
  readonly tenantName: string;
  readonly language: LifeDeckLanguage;
}): Deck {
  if (language === "english") return {
    title: "Life insurance · Term Life & IUL",
    slides: [
      slide("open", "What would you like to protect?", `${agentName} · AI assistant at ${tenantName}`, [
        "We can focus on Term Life, IUL or both.",
        "A licensed agent can review personal options and quotes.",
      ], "What would make our time together useful?"),
      slide("discovery", "Start with everyday life", "Think of a month without your income.", [
        "Which bills would still need to be paid?",
        "Consider any coverage and savings already in place.",
      ], "How long would someone need that support?"),
      slide("term", "Term Life", "Protection for a set period, such as the years left on a mortgage.", [
        "A covered death during the term can provide money for beneficiaries.",
        "Term policies generally do not build cash value.",
      ], "What expense has a clear end date for you?"),
      slide("renewal", "When the term ends", "Check the dates before you decide.", [
        "If renewal is available, the premium may increase.",
        "Some policies allow conversion to permanent insurance within a limited window.",
      ], "What might you still need to cover after that date?"),
      slide("iul", "Indexed universal life (IUL)", "Permanent life insurance designed for longer needs.", [
        "Interest may be linked to an index. The formula can include a floor and a cap.",
        "The crediting floor does not protect the entire cash value.",
      ], "What would you like to understand about the cash value?"),
      slide("costs", "When little interest is credited", "Insurance costs and other charges continue.", [
        "Charges can reduce the cash value, even in a year with no credit.",
        "More funding may be needed to keep coverage from lapsing.",
      ], "How would a higher premium affect your plans?"),
      slide("compare", "Compare the same need", "Start with the same benefit and time horizon.", [
        "Term Life covers a defined period. Check renewal costs.",
        "IUL can last longer. Check charges, funding and conditions for keeping it in force.",
      ], "Which difference matters most to your family?"),
      slide("review", "Read the illustration", "Ask for the insurer’s illustration when available.", [
        "Separate contractual guarantees and their conditions from projections.",
        "Compare how long coverage lasts if interest credits are lower.",
      ], "In your own words, which values could change?"),
      slide("next", "Choose your next step", "You can pause here.", [
        "Keep your questions for a licensed insurance agent.",
        "An application, approval and active coverage are separate steps.",
      ], "Would you like to review a question with a licensed agent?"),
    ],
  };
  if (language === "spanish") return {
    title: "Seguro de vida · Term Life e IUL",
    slides: [
      slide("open", "¿Qué le gustaría proteger?", `${agentName} · Asistente de IA de ${tenantName}`, [
        "Podemos hablar de Term Life, de IUL o de ambos.",
        "Un agente con licencia puede revisar opciones personales y cotizaciones.",
      ], "¿Qué le gustaría aclarar hoy?"),
      slide("discovery", "Su día a día", "Imagine un mes sin sus ingresos.", [
        "¿Qué gastos seguiría pagando su familia?",
        "Tenga en cuenta los ahorros y la cobertura que ya tiene.",
      ], "¿Durante cuánto tiempo haría falta ese apoyo?"),
      slide("term", "Term Life", "Seguro a plazo, por ejemplo, mientras paga la hipoteca.", [
        "Si ocurre un fallecimiento cubierto durante el plazo, los beneficiarios pueden recibir el pago.",
        "Por lo general, este seguro no acumula valor en efectivo.",
      ], "¿Qué gasto tiene una fecha de fin clara?"),
      slide("renewal", "Cuando termina el plazo", "Conviene revisar las fechas del contrato.", [
        "Si se permite renovar, la prima puede subir.",
        "Algunas pólizas permiten pasar a un seguro permanente dentro de un plazo limitado.",
      ], "¿Qué gastos seguirían después de esa fecha?"),
      slide("iul", "Vida universal indexada (IUL)", "Seguro permanente diseñado para necesidades a largo plazo.", [
        "El interés puede depender de un índice. La fórmula puede incluir un mínimo y un tope.",
        "El mínimo de acreditación no protege todo el valor en efectivo.",
      ], "¿Qué le gustaría aclarar sobre el valor en efectivo?"),
      slide("costs", "Cuando se acredita poco interés", "El costo del seguro y los demás cargos continúan.", [
        "Los cargos pueden reducir el saldo, incluso en un año sin intereses.",
        "Podría necesitar aportar más para evitar que la póliza caduque.",
      ], "¿Cómo afectaría un pago mayor a sus planes?"),
      slide("compare", "Compare la misma necesidad", "Use el mismo beneficio y el mismo período.", [
        "Term Life cubre un plazo definido. Revise el costo de renovar.",
        "La IUL puede durar más. Revise cargos, aportes y condiciones de vigencia.",
      ], "¿Qué diferencia importa más para su familia?"),
      slide("review", "Cómo leer la ilustración", "Pida la ilustración de la aseguradora cuando esté disponible.", [
        "Distinga las garantías del contrato y sus condiciones de las proyecciones.",
        "Revise cuánto duraría la cobertura si se acreditara menos interés.",
      ], "En sus palabras, ¿qué valores podrían cambiar?"),
      slide("next", "El siguiente paso", "Puede tomarse su tiempo.", [
        "Guarde sus preguntas para un agente de seguros con licencia.",
        "La solicitud, la aprobación y el inicio de la cobertura son pasos distintos.",
      ], "¿Le gustaría revisar alguna duda con un agente con licencia?"),
    ],
  };
  return {
    title: "Seguro de vida · Term Life e IUL",
    slides: [
      slide("open", "O que você quer proteger?", `${agentName} · Assistente de IA da ${tenantName}`, [
        "Podemos falar de Term Life, de IUL ou comparar os dois.",
        "Um agente licenciado pode avaliar opções e cotações para você.",
      ], "O que você gostaria de esclarecer hoje?"),
      slide("discovery", "A rotina da sua família", "Imagine um mês sem a sua renda.", [
        "Quais despesas continuariam chegando?",
        "Considere a reserva e a cobertura que você já tem.",
      ], "Por quanto tempo alguém precisaria desse apoio?"),
      slide("term", "Term Life", "Seguro por prazo definido, como os anos que faltam para quitar a casa.", [
        "Em caso de morte coberta durante o prazo, os beneficiários podem receber a indenização.",
        "Em geral, essa modalidade não acumula valor em dinheiro.",
      ], "Qual despesa tem uma data clara para terminar?"),
      slide("renewal", "Quando o prazo termina", "Confira as datas do contrato.", [
        "Se houver renovação, o valor pago pelo seguro pode subir.",
        "Algumas apólices permitem a conversão para seguro permanente dentro de um prazo.",
      ], "O que ainda precisaria de proteção depois dessa data?"),
      slide("iul", "Vida universal indexada (IUL)", "Seguro permanente pensado para necessidades de longo prazo.", [
        "Os juros podem acompanhar um índice, com piso e teto definidos pela fórmula do contrato.",
        "O piso vale para o crédito de juros e não protege todo o saldo.",
      ], "O que você quer entender sobre o valor acumulado?"),
      slide("costs", "E se os juros forem baixos?", "O custo do seguro e as demais cobranças continuam.", [
        "Mesmo em um ano sem crédito de juros, as cobranças podem reduzir o saldo.",
        "Pode ser preciso pagar mais para evitar a perda da cobertura.",
      ], "Como um pagamento maior afetaria seus planos?"),
      slide("compare", "Compare a mesma necessidade", "Considere o mesmo valor de proteção e o mesmo período.", [
        "O Term Life cobre um prazo definido. Confira o custo da renovação.",
        "O IUL pode durar mais. Confira os custos, os pagamentos e as condições de vigência.",
      ], "Qual diferença pesa mais para a sua família?"),
      slide("review", "Como ler a ilustração", "Peça a ilustração da seguradora quando disponível.", [
        "Separe as garantias contratuais e suas condições das projeções.",
        "Veja por quanto tempo a cobertura duraria se os juros fossem menores.",
      ], "Nas suas palavras, quais valores podem mudar?"),
      slide("next", "O próximo passo é seu", "Você pode parar por aqui e pensar com calma.", [
        "Guarde suas perguntas para um agente de seguros licenciado.",
        "Enviar uma proposta, receber aprovação e ter cobertura ativa são etapas diferentes.",
      ], "Você gostaria de rever alguma dúvida com um agente licenciado?"),
    ],
  };
}
