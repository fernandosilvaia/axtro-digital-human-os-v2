// Respostas educativas em português. O chamador trata recusa, revisão e escolha
// individual antes desta etapa. Dúvidas fora do roteiro seguem para a conversa.
const declineOrDefer = /\b(?:nao (?:quero|preciso|obrigad[ao]|tenho interesse)|pare|parar(?! de pagar)|chega|encerra\w*|prefiro|vou pensar|ja tenho|esta caro|ta caro)\b/;
const individual = /\b(?:devo|melhor|ideal|recomenda\w*|vale a pena|pra mim|para mim|meu caso|contratar|cotacao|quanto|preco|aprovad[oa]|imposto\w*|isencao|saude|diagnostico|doenca|exames?|elegivel)\b/;
const explanation = /\b(?:o que (?:e|sao|significa)|como (?:e|sao|funciona|funcionam)|explique|explica|pode (?:me )?explicar|quero (?:entender|saber)|nao entendi|tenho duvida sobre|qual (?:e )?a diferenca|compare|compara|pode comparar)\b/;

export function maryProductReply(text: string): string | null {
  const q = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (declineOrDefer.test(q) || individual.test(q)) return null;
  if (/\b(?:veteran[oa]s?|veterans?|va)\b/.test(q) && /\b(?:voces sao|e (?:um programa )?(?:da|do)|governo|substitui|department of veterans affairs|beneficio da va)\b/.test(q)) {
    return "Sou a Mary, assistente de IA da Billion. Não represento o governo nem o Departamento de Assuntos de Veteranos. Para verificar benefícios oficiais, consulte o VA diretamente.";
  }
  const explain = explanation.test(q);
  const question = /\b(?:posso|quando|por que|o que acontece)\b/.test(q)
    || (text.includes("?") && /\b(?:pode|e garantid[oa]|sao garantid[ao]s|tem|cobre|acaba|reduz|perco|diminui|vence|recebo|quita|e (?:um )?investimento)\b/.test(q));
  if (!explain && !question) return null;

  const term = /\b(?:term(?: life)?|seguro (?:de vida )?(?:temporario|por prazo))\b/.test(q);
  const iul = /\b(?:iul|seguro (?:de vida )?universal indexado)\b/.test(q);
  const whole = /\bwhole life\b/.test(q);
  const policy = term || iul || whole || /\b(?:apolice|seguro de vida)\b/.test(q);

  if (explain && /\b(?:annuity|annuities|anuidade)\b/.test(q)) {
    return "Uma annuity é um contrato com uma seguradora que pode transformar uma reserva em renda. No Whole Life, o foco é o benefício do seguro de vida. Você quer entender renda futura ou proteção para a família?";
  }
  if (policy && /\b(?:trocar|troca|substitui\w*|cancelar)\b/.test(q)) {
    return "Trocar uma apólice pode mudar custos e benefícios e deixar um intervalo sem cobertura. Antes de qualquer mudança, peça a um agente licenciado que compare os dois contratos.";
  }
  if (/\b(?:beneficios? em vida|living benefits?|antecipacao do beneficio)\b/.test(q)) {
    return "Algumas apólices permitem antecipar parte do benefício se ocorrer uma situação prevista na cláusula. Isso pode reduzir o valor que fica para os beneficiários. Quer entender quais condições conferir no contrato?";
  }
  if (policy && /\b(?:emprestimos?|pegar emprestado)\b/.test(q)) {
    return "Um empréstimo depende de valor acumulado disponível e das regras da apólice. A dívida e os juros em aberto podem reduzir o benefício para a família.";
  }
  if ((policy || /\bseguradora\b/.test(q)) && /\b(?:ilustracao|projecoes|projecao|simulacao)\b/.test(q)) {
    return "A ilustração da seguradora separa o que o contrato garante dos valores que podem mudar. Uma projeção depende das hipóteses usadas. Quer ver o que conferir se os juros forem menores?";
  }
  if (term && iul && !whole && explain) {
    return "O Term Life protege por prazo definido e a renovação pode ficar mais cara. O IUL pode durar mais, mas a cobertura pode acabar se faltar saldo para os custos. Por quanto tempo a proteção faria diferença?";
  }
  if (term && !iul && !whole) {
    if (/\b(?:renova\w*|convert\w*|conversao|vence|termina\w*|acaba\w*|fim do prazo|expira\w*)\b/.test(q)) {
      return "No fim do prazo, a cobertura do Term Life pode acabar. Renovar pode custar mais e a opção de converter em seguro permanente depende das condições e dos prazos da apólice.";
    }
    if (explain || /\b(?:resgate|acumula\w*|valor em dinheiro)\b/.test(q)) {
      return "O Term Life protege por um prazo definido e normalmente não acumula valor de resgate. Que despesa da família tem uma data para terminar?";
    }
  }
  if (iul && !term && !whole) {
    if (/\b(?:cap|teto|taxa de participacao)\b/.test(q)) {
      return "Na opção indexada do IUL, a taxa de participação define quanto da variação do índice entra no cálculo. Se houver um teto, ele limita os juros creditados. Os custos ainda podem reduzir o saldo.";
    }
    if (/\b(?:parar de pagar|pausar|suspender|deixar de pagar|nao pagar)\b/.test(q)) {
      return "Mesmo se o IUL permitir uma pausa nos pagamentos, os custos continuam. Se o saldo não for suficiente, a apólice pode perder a vigência. Peça a um agente licenciado que confira essa condição antes de mudar os pagamentos.";
    }
    if (/\b(?:piso|zero|garantid\w*|garantia|perder|perco|rendimento|diminu\w*)\b/.test(q)) {
      return "Mesmo com um piso para o crédito de juros do IUL, os custos podem reduzir o saldo. Se faltar saldo para cobri-los, a apólice pode perder a vigência. Quer entender como conferir esse risco na ilustração?";
    }
    if (explain || /\binvestimento\b/.test(q)) {
      return "O IUL é um seguro de vida universal em que os juros podem depender de um índice, sem comprar ações diretamente. Os custos podem reduzir o saldo e, se faltar dinheiro para cobri-los, a proteção pode acabar.";
    }
  }
  if (whole && !term && !iul && explain) {
    return "O Whole Life é um seguro permanente que costuma acumular valor de resgate. Para manter a cobertura, é preciso cumprir as condições de pagamento da apólice.";
  }
  if (/\b(?:final expense|despesas finais)\b/.test(q) && /\b(?:carencia|primeiros anos|imediat\w*|desde o inicio)\b/.test(q)) {
    return "Em alguns contratos de despesas finais, o valor pago nos primeiros anos pode ser limitado. Verifique na apólice quando começa o benefício integral e quais condições se aplicam.";
  }
  if (explain && /\b(?:final expense|seguro (?:para |de )?despesas finais)\b/.test(q)) {
    return "Final Expense é um seguro de vida voltado a despesas finais, como as de funeral. O valor e as condições de pagamento dependem da apólice.";
  }
  if (/\b(?:mortgage protection|seguro (?:de vida )?(?:para |da |de )?(?:hipoteca|financiamento imobiliario)|protecao hipotecaria)\b/.test(q)) {
    return "Um seguro de vida pode ajudar a família a pagar o financiamento da casa. Para saber se a dívida seria quitada, confira quem recebe o benefício, o valor e o prazo da cobertura.";
  }
  return null;
}
