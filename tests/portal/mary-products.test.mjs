import assert from "node:assert/strict";
import test from "node:test";
import { maryProductReply } from "../../apps/portal/src/lib/brain/mary-products.ts";
import { enforceLifeInsuranceCompliance } from "../../apps/portal/src/lib/brain/compliance-sentinel.ts";
import { unverifiedLifeAction } from "../../apps/portal/src/lib/brain/life-insurance.ts";

test("Mary responde dúvidas de produto com limites, sem acionar venda nem repetir o texto recebido", () => {
  for (const [question, expected] of [
    ["O que é Term Life?", /prazo definido.*normalmente não acumula/],
    ["O que acontece depois que o term vence?", /Renovar pode custar mais.*converter.*depende/],
    ["Como funciona o IUL", /índice.*custos.*proteção pode acabar/],
    ["IUL é um investimento?", /seguro de vida universal.*sem comprar ações/],
    ["O que é a taxa de participação no IUL?", /variação do índice.*teto.*custos/],
    ["O rendimento do IUL é garantido?", /piso.*custos podem reduzir/],
    ["Posso parar de pagar o IUL?", /perder a vigência/],
    ["As projeções da ilustração do IUL são garantidas?", /contrato garante.*valores que podem mudar/],
    ["Qual a diferença entre Term e IUL?", /prazo definido.*faltar saldo/],
    ["Pode me explicar o whole life?", /permanente.*resgate/],
    ["Tenho dúvida sobre Final Expense", /funeral.*dependem da apólice/],
    ["Final Expense tem carência?", /primeiros anos.*benefício integral/],
    ["Vocês são do governo para veteranos?", /Não represento o governo/],
    ["Qual a diferença entre Annuity e Whole Life?", /renda.*Whole Life/],
    ["Mortgage Protection quita a dívida?", /quem recebe o benefício.*prazo/],
    ["Como funcionam os benefícios em vida?", /antecipar.*cláusula.*reduzir/],
    ["Um empréstimo do IUL reduz o benefício?", /juros em aberto.*reduzir/],
    ["Posso trocar a apólice por Term?", /intervalo sem cobertura.*agente licenciado/],
  ]) {
    const reply = maryProductReply(question);
    assert.match(reply, expected, question);
    assert.equal(maryProductReply(question + " MARCADOR"), reply);
    assert.ok((reply.match(/\?/g) ?? []).length <= 1);
    assert.ok(reply.length <= 270);
    assert.equal(unverifiedLifeAction(reply, "education"), false);
    assert.deepEqual(enforceLifeInsuranceCompliance(reply, "portuguese"), { reply, violations: [] });
  }
});

test("Mary mantém o fluxo normal para recusas, objeções, decisões e falas sem pedido de explicação", () => {
  for (const message of [
    "", "term", "IUL?", "Como funciona?", "What is Term Life?", "Sim, entendi o IUL",
    "Já me explicaram o que eu precisava sobre Term", "Meu IUL tem um piso",
    "Não quero saber como funciona o Term", "Pare, já sei o que é IUL", "Como funciona o Term? Não, obrigado.",
    "Já tenho um seguro, como funciona o IUL?", "O que é melhor, Term ou IUL?", "Quanto custa o IUL?",
    "Como contratar o Term?", "Como é o imposto sobre o IUL?", "Posso cancelar o cartão?", "Como funciona o IUL com minha doença?",
  ]) assert.equal(maryProductReply(message), null, message);
});
