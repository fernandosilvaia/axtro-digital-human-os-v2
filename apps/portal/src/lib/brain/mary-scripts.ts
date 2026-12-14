// Roteiros revisados compartilhados com o ensaio público. Sem dependência de servidor.
export const maryKey = (s: string) => s.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function maryPrivateData(speech: string): boolean {
  return /\b(?:contato (?:dele|dela|de um amigo)|(?:telefone|numero|nome|email|e mail) (?:dele|dela|do meu amigo|da minha amiga)|posso te passar|vou te passar|anota (?:ai |o )?numero|meu (?:ssn|telefone|numero|e mail|email))\b/.test(maryKey(speech))
    || /(?:\d\D{0,3}){7}|\S@[^\s@]+\.\S+/u.test(speech);
}
export const maryPrivacyReply = "Para preservar a privacidade, não passe nomes nem telefones aqui. A própria pessoa pode procurar a equipe se quiser.";
// A request for a person is not permission to submit a request or continue selling.
export function wantsHuman(speech: string): boolean {
  return speech.split(/[.!?,;:\n]+/u).some(part => {
    const q = maryKey(part).replace(/^(?:(?:isso |o seguro |o preco )?(?:esta |ta |ficou |e |achei )?(?:muito )?car[oa]|nao cabe no (?:meu )?orcamento) (?:e |mas )?/, "");
    if (/\b(?:nao quero|nao preciso|nao desejo|prefiro nao|sem falar|nao me transfira|se eu|caso eu|e se)\b/.test(q)) return false;
    if (/\b(?:pessoa|alguem) (?:da minha|da familia|que|com|do meu)\b/.test(q)) return false;
    return /^(?:(?:mary|por favor|eu|agora|mas|so|entao|sim) )*(?:(?:(?:quero|queria|posso|prefiro|preciso|gostaria de|poderia|deixe me) )?(?:falar|conversar) com|(?:(?:voce )?(?:pode|consegue|poderia) )?(?:me )?(?:passa|passar|passe|transfere|transferir|transfira) (?:para|pra)|quero|preciso de|prefiro) (?:(?:um|uma|o|a) )?(?:pessoa|alguem|human[oa]|atendente|agente|corretora?|especialista|atendimento humano)\b/.test(q)
      || /^(?:atendimento humano|atendente|humano)(?: por favor)?$/.test(q);
  });
}
export const humanGuidance = "Entendi. Você prefere falar com uma pessoa. Para continuar, procure um agente licenciado da equipe. Não há transferência automática aqui.";
export const referralOffer = "Que bom que ajudou. Se lembrar de até cinco pessoas que tenham essa dúvida, quer um texto para compartilhar com elas? Não precisa me dizer nomes.";
export const referralText = "Uma sugestão seria “Lembrei de você numa conversa sobre proteção da família com a Mary, assistente de IA da Billion. Quer que eu te apresente à equipe?”";
export const advertisedPrice = "O exemplo do anúncio pode usar condições diferentes. Um agente licenciado pode conferir a mesma cobertura e o mesmo prazo em uma cotação oficial.";
export const sustainableBudget = "O importante é que a mensalidade caiba até nos meses apertados. Não precisa dizer valores aqui. Quer comparar o que pode mudar com o tempo?";
export const priceQuestion = "Entendo. O valor ficou acima do que você viu no anúncio ou pesaria no orçamento de todo mês?";
export const noIntroduction = "Tudo bem. Não precisa indicar ninguém.";
export function priceFollowUp(previous: string, speech: string): string | null {
  if (previous !== priceQuestion) return null;
  const q = maryKey(speech);
  if (/\b(?:nao|mas|duvida|e se)\b/.test(q)) return null;
  if (/\b(?:orcamento|mensalidade|por mes|pesa|pesaria|bolso)\b/.test(q)) return sustainableBudget;
  if (/\b(?:anuncio|propaganda|publicidade)\b/.test(q)) return advertisedPrice;
  return null;
}
export function maryObjection(speech: string): string | null {
  const q = maryKey(speech);
  if (/\b(?:nao confio|golpe|fraude|desconfio)\b/.test(q)) return "Faz sentido conferir. Sou a Mary, assistente de IA da Billion. Você pode verificar a empresa por um canal oficial antes de continuar, sem passar dados aqui.";
  if (/\b(?:plano de saude|seguro (?:de )?saude)\b/.test(q)) return "Você está falando de cobertura de saúde. Seguro de vida tem outra finalidade e não substitui um plano de saúde. Era o plano de saúde que você queria entender?";
  if (/\b(?:documentacao|imigracao|status migratorio|sem documentos|ssn|itin)\b/.test(q)) return "Não precisa informar documentos ou situação migratória aqui. Um agente licenciado pode verificar as exigências da seguradora em canal seguro.";
  if (/\b(?:ja tenho seguro no brasil|seguro (?:do|no) brasil)\b/.test(q)) return "Vale conferir na sua apólice quais situações estão cobertas fora do Brasil. Um agente licenciado pode revisar isso antes de qualquer mudança.";
  if (/\b(?:ja tenho (?:um )?seguro|ja sou segurad[oa])\b/.test(q)) return "Vamos partir da sua proteção atual. O que você gostaria de conferir nela antes de pensar em qualquer mudança?";
  if (/\b(?:nao cabe|nao consigo pagar|sem dinheiro|sem condicoes|nao posso pagar)\b/.test(q)) return "Faz sentido respeitar seu orçamento. Podemos parar aqui, sem assumir nenhum compromisso.";
  if (/\b(?:car[oa]|acima do que|muito dinheiro|fora do orcamento)\b/.test(q)) return priceQuestion;
  if (/\b(?:manda|mandar|envia|enviar)\b.*\bwhats(?:app)?\b/.test(q)) return "Não consigo enviar mensagens nesta conversa. Quer um resumo curto para você anotar?";
  return null;
}
