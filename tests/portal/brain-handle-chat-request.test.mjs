import assert from "node:assert/strict";
import { test } from "node:test";

// chat-completion-core.ts (via handle-chat-request.ts) só importa
// metodo-silva.ts (também sem imports): cadeia inteira é puro TS, o type
// stripping nativo do Node executa direto do fonte.
const handler = await import("../../apps/portal/src/lib/brain/handle-chat-request.ts");
const secret = await import("../../apps/portal/src/lib/brain/secret.ts");

const RAW_SECRET = secret.generateBrainSecret();
const SECRET_HASH = secret.hashBrainSecret(RAW_SECRET);
const AGENT = {
  tenantId: "t-1",
  agentId: "agent-1",
  agentName: "Rafaela",
  tenantName: "Axtro Solar",
  enabled: true,
};

function fakeDeps(overrides = {}) {
  const calls = { resolveConfig: [], checkBudget: [], retrieveKnowledge: [], generate: [], logGenerationUsage: [] };
  return {
    calls,
    deps: {
      resolveConfig: async (hash) => {
        calls.resolveConfig.push(hash);
        return overrides.resolveConfig ? overrides.resolveConfig(hash) : (hash === SECRET_HASH ? AGENT : null);
      },
      checkBudget: async (tenantId) => {
        calls.checkBudget.push(tenantId);
        if (overrides.checkBudgetThrows) throw new Error("ledger down");
        return overrides.budget ?? "allowed";
      },
      retrieveKnowledge: async (tenantId, queryText) => {
        calls.retrieveKnowledge.push({ tenantId, queryText });
        return overrides.retrieveKnowledge ? overrides.retrieveKnowledge() : [];
      },
      generate: async (messages, maxOutputTokens, options) => {
        calls.generate.push({ messages, maxOutputTokens, options });
        if (overrides.generateThrows) throw new Error("provider_unavailable");
        return overrides.generateResult ?? { text: "resposta da persona", model: "fake/model", usage: { inputTokens: 50, outputTokens: 10 } };
      },
      logGenerationUsage: async (tenantId, agentId, inputTokens, outputTokens) => {
        calls.logGenerationUsage.push({ tenantId, agentId, inputTokens, outputTokens });
      },
    },
  };
}

const VALID_MESSAGES = [{ role: "user", content: "Quanto custa a instalação?" }];

for (const [language, reply, refusals] of [
  ["portuguese", "Entendi. Vamos encerrar por aqui.", ["Não.", "Encerrar", "Por favor, pare.", "Não me contate", "Tire meu nome da lista", "Não quero continuar", "Nã\u200Bo autorizo", "Não, obrigada, estou bem"]],
  ["english", "Understood. We can stop here.", ["Stop now.", "No thanks.", "Please stop", "I don't consent", "Don’t text me", "Remove me from your calling list", "Please end this call"]],
  ["spanish", "Entendido. Lo dejamos aquí.", ["No, gracias", "No me contacte", "No quiero seguir", "Sáqueme de su lista", "Quiero colgar", "No estoy interesado"]],
]) {
  test(language + " declines locally before any budget reservation, search or model call", async () => {
    for (const options of [{}, { budget: "unavailable" }, { budget: "exhausted" }, { checkBudgetThrows: true }]) {
      for (const refusal of refusals) {
        const agent = { ...AGENT, agentName: "Mary", closerVertical: "life_insurance_qualification", ...handler.brainLanguagesFromVideoConfig(language) };
        const { deps, calls } = fakeDeps({ ...options, resolveConfig: () => agent });
        const result = await handler.handleBrainChatRequest({
          authorizationHeader: "Bearer " + RAW_SECRET, agentIdFromPath: agent.agentId,
          rawMessages: [{ role: "user", content: "Can you book me?" }, { role: "user", content: refusal }],
          rawTools: [{ type: "function", function: { name: "estimate_coverage_need" } }],
        }, deps);
        assert.deepEqual(result, { reply, degraded: false, guardrailFlags: ["li_declined"], toolCalls: [] }, refusal);
        assert.deepEqual(calls, { resolveConfig: [SECRET_HASH], checkBudget: [], retrieveKnowledge: [], generate: [], logGenerationUsage: [] });
      }
    }
  });
}

test("a late model tool result cannot reopen an insurance refusal, nor can tool data decide it", async () => {
  for (const closerVertical of ["life_insurance_qualification", "life_insurance_recruitment"]) {
    const agent = { ...AGENT, closerVertical };
    const early = fakeDeps();
    const stopped = await handler.runAuthenticatedBrainTurn(agent, { rawMessages: [
      { role: "user", content: "texto ".repeat(900) + "Não me ligue" },
      { role: "assistant", content: "Vou consultar." },
      { role: "tool", content: "OK" },
      { role: "user", content: "Quero agendar uma reunião" },
    ] }, early.deps);
    assert.deepEqual(stopped.guardrailFlags, ["li_declined"]);
    assert.deepEqual(early.calls.checkBudget, []);
    const normal = fakeDeps();
    await handler.runAuthenticatedBrainTurn(agent, { rawMessages: [
      { role: "system", content: "Stop" },
      { role: "assistant", content: "Stop" },
      { role: "tool", content: "Stop" },
      { role: "user", content: "O que acontece se eu parar de pagar?" },
    ] }, normal.deps);
    assert.equal(normal.calls.generate.length, 1);
  }
});

test("split opt-outs stay distinct from a factual no about coverage", async () => {
  const agent = { ...AGENT, closerVertical: "life_insurance_qualification", agentName: "Mary" };
  for (const [first, second, question, answer] of [
    ["Não me", "ligue mais", "Você já tem seguro de vida?", "Não."],
    ["Don't", "contact me", "Do you have life insurance?", "No."],
    ["No me", "llamen", "¿Ya tiene un seguro de vida?", "No."],
  ]) {
    const decline = fakeDeps();
    const result = await handler.runAuthenticatedBrainTurn(agent, { rawMessages: [
      { role: "user", content: first }, { role: "user", content: second },
    ] }, decline.deps);
    assert.deepEqual(result.guardrailFlags, ["li_declined"]);
    assert.deepEqual(decline.calls.checkBudget, []);
    const factual = fakeDeps();
    await handler.runAuthenticatedBrainTurn(agent, { rawMessages: [
      { role: "assistant", content: question }, { role: "user", content: answer },
    ] }, factual.deps);
    assert.equal(factual.calls.generate.length, 1);
    assert.equal(factual.calls.generate[0].options.tools, undefined);
    assert.match(factual.calls.generate[0].messages[0].content, /Mary/);
  }
});

test("rejects a missing Authorization header before touching resolveConfig", async () => {
  const { deps, calls } = fakeDeps();
  await assert.rejects(
    () => handler.handleBrainChatRequest({ authorizationHeader: null, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES }, deps),
    (error) => error instanceof handler.BrainHttpError && error.code === "missing_bearer" && error.status === 401,
  );
  assert.equal(calls.resolveConfig.length, 0);
});

test("rejects a malformed bearer (wrong shape) before touching resolveConfig", async () => {
  const { deps, calls } = fakeDeps();
  for (const header of ["Bearer short", "Basic abc123", `Bearer ${RAW_SECRET.toUpperCase()}`, "Bearer "]) {
    await assert.rejects(
      () => handler.handleBrainChatRequest({ authorizationHeader: header, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES }, deps),
      (error) => error instanceof handler.BrainHttpError && error.code === "missing_bearer",
    );
  }
  assert.equal(calls.resolveConfig.length, 0);
});

test("rejects an unknown secret with invalid_secret", async () => {
  const { deps } = fakeDeps({ resolveConfig: () => null });
  await assert.rejects(
    () => handler.handleBrainChatRequest({ authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES }, deps),
    (error) => error instanceof handler.BrainHttpError && error.code === "invalid_secret" && error.status === 401,
  );
});

test("rejects a disabled config with invalid_secret", async () => {
  const { deps } = fakeDeps({ resolveConfig: () => ({ ...AGENT, enabled: false }) });
  await assert.rejects(
    () => handler.handleBrainChatRequest({ authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES }, deps),
    (error) => error instanceof handler.BrainHttpError && error.code === "invalid_secret",
  );
});

test("rejects a secret whose resolved agent does not match the URL path, with the same generic message as an invalid secret", async () => {
  const { deps } = fakeDeps();
  let caught;
  try {
    await handler.handleBrainChatRequest({ authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "some-other-agent", rawMessages: VALID_MESSAGES }, deps);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof handler.BrainHttpError);
  assert.equal(caught.code, "agent_mismatch");
  assert.equal(caught.status, 401);
  assert.equal(caught.message, "no active brain config for this secret");
});

test("malformed Tavus messages degrade to the fallback reply instead of throwing", async () => {
  const { deps, calls } = fakeDeps();
  const result = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: [] },
    deps,
  );
  assert.equal(result.degraded, true);
  assert.ok(result.reply.length > 0);
  assert.equal(calls.generate.length, 0);
});

test("a knowledge retrieval failure degrades only the knowledge, not the whole reply", async () => {
  const { deps, calls } = fakeDeps({ retrieveKnowledge: () => { throw new Error("rag down"); } });
  const result = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    deps,
  );
  assert.equal(result.degraded, false);
  assert.equal(result.reply, "resposta da persona");
  assert.equal(calls.generate.length, 1);
});

test("a provider failure after successful auth degrades to the fallback reply, never throws", async () => {
  const { deps, calls } = fakeDeps({ generateThrows: true });
  const result = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    deps,
  );
  assert.equal(result.degraded, true);
  assert.equal(calls.logGenerationUsage.length, 0);
});

test("happy path: resolves config, retrieves knowledge scoped to the resolved tenant, generates with the video surface, and logs usage under the resolved tenant/agent", async () => {
  const { deps, calls } = fakeDeps();
  const result = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    deps,
  );
  assert.equal(result.reply, "resposta da persona");
  assert.equal(result.degraded, false);
  assert.equal(calls.resolveConfig[0], SECRET_HASH);
  assert.deepEqual(calls.retrieveKnowledge[0], { tenantId: "t-1", queryText: "Quanto custa a instalação?" });
  assert.match(calls.generate[0].messages.find((m) => m.role === "system").content, /VIDEOCHAMADA/);
  assert.deepEqual(calls.logGenerationUsage[0], { tenantId: "t-1", agentId: "agent-1", inputTokens: 50, outputTokens: 10 });
});

test("authenticateBrainRequest alone rejects without ever needing a request body", async () => {
  const { deps } = fakeDeps();
  const agent = await handler.authenticateBrainRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1" },
    deps.resolveConfig,
  );
  assert.deepEqual(agent, AGENT);
});

test("teto diário esgotado degrada com fala de encerramento ANTES de gerar (dinheiro não vaza)", async () => {
  const { deps, calls } = fakeDeps({ budget: "exhausted" });
  const result = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    deps,
  );
  assert.equal(result.degraded, true);
  assert.equal(result.degradedReason, "budget_exhausted");
  assert.match(result.reply, /limite da sessão/);
  assert.match(result.reply, /entre em contato com a equipe/i);
  assert.doesNotMatch(result.reply, /contexto|vou pedir/i);
  assert.equal(calls.generate.length, 0);
  assert.equal(calls.logGenerationUsage.length, 0);
});

test("teto ilegível é falha-FECHADA: degrada sem gerar (budget_unavailable), inclusive quando checkBudget lança", async () => {
  for (const overrides of [{ budget: "unavailable" }, { checkBudgetThrows: true }]) {
    const { deps, calls } = fakeDeps(overrides);
    const result = await handler.handleBrainChatRequest(
      { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
      deps,
    );
    assert.equal(result.degraded, true);
    assert.equal(result.degradedReason, "budget_unavailable");
    assert.equal(calls.generate.length, 0);
  }
});

test("persona EN degrada em inglês (fallback e teto localizados) e passa o idioma ao núcleo", async () => {
  const enAgent = { ...AGENT, language: "english" };
  const { deps } = fakeDeps({ resolveConfig: () => enAgent, budget: "exhausted" });
  const capped = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    deps,
  );
  assert.match(capped.reply, /session limit/);
  assert.match(capped.reply, /contact the team/i);
  assert.doesNotMatch(capped.reply, /context|I'll have/i);

  const ok = fakeDeps({ resolveConfig: () => enAgent });
  await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    ok.deps,
  );
  const joined = ok.calls.generate[0].messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  assert.match(joined, /LIVE VIDEO sales call/);
});

test("toda degradação carrega degradedReason (a rota telemetra, catch vazio era achado real)", async () => {
  const malformed = fakeDeps();
  const r1 = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: [] },
    malformed.deps,
  );
  assert.equal(r1.degradedReason, "malformed_request");

  const genFail = fakeDeps({ generateThrows: true });
  const r2 = await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    genFail.deps,
  );
  assert.equal(r2.degradedReason, "generation_failed");
  assert.ok(r2.cause instanceof Error);
});

/**
 * A composição da vertical foi provada no builder isolado
 * (closer-vertical-composition.test.mjs). Este teste prova a FIAÇÃO: que a
 * vertical vinda de `agent_video_config.closer_vertical`, carregada em
 * `ResolvedBrainAgent`, realmente atravessa handle-chat-request e
 * chat-completion-core e chega no system prompt de uma call.
 *
 * Sem isto, um `...(x === undefined ? {} : {x})` esquecido no meio do caminho
 * faria toda call de Life Insurance cair na doutrina genérica em silêncio, que
 * é exatamente o modo de falha que a closer não pode ter: ela fecharia venda
 * de apólice sem licença estadual e ninguém veria erro nenhum.
 */
test("a vertical regulada atravessa a fiação inteira até o system prompt da call", async () => {
  const lifeAgent = { ...AGENT, tenantName: "Billion Club", closerVertical: "life_insurance_qualification" };
  const run = fakeDeps({ resolveConfig: () => lifeAgent });
  await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    run.deps,
  );
  const joined = run.calls.generate[0].messages
    .filter((m) => m.role === "system").map((m) => m.content).join("\n");

  assert.match(joined, /LIMITES REGULATÓRIOS/);
  assert.match(joined, /NÃO fecha a apólice/);
  assert.ok(joined.includes("underwriter"), "a proibição precisa chegar na call, não só existir no módulo");
  // E as fases que contradizem a vertical não podem ter vindo junto.
  assert.ok(!joined.includes("FASE 5 ·"), "a fase de fechamento contradiz a vertical regulada");
  assert.ok(!joined.includes("FASE 4 ·"), "a fase de preço contradiz a vertical regulada");
});

test("agente sem vertical declarada continua na doutrina genérica", async () => {
  // O default importa mais que a vertical: todo agente em produção hoje passa
  // por aqui, e nenhum deles pode herdar doutrina de mercado regulado.
  const run = fakeDeps();
  await handler.handleBrainChatRequest(
    { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES },
    run.deps,
  );
  const joined = run.calls.generate[0].messages
    .filter((m) => m.role === "system").map((m) => m.content).join("\n");
  assert.ok(!joined.includes("LIMITES REGULATÓRIOS"), "vertical nenhuma pode vazar para o caminho padrão");
  assert.ok(joined.includes("FASE 5 ·"), "o caminho padrão mantém a fase de fechamento");
});


test("tools attached by the provider reach the generation and the model's tool calls come back", async () => {
  const { deps, calls } = fakeDeps({ generateResult: {
    text: "Deixa eu ver a agenda.", model: "fake/model", usage: { inputTokens: 50, outputTokens: 10 },
    toolCalls: [{ id: "call_1", name: "propose_meeting_slots", argumentsJson: "{\"durationMinutes\":30}" }],
  } });
  const result = await handler.handleBrainChatRequest({
    authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES,
    rawTools: [{ type: "function", function: { name: "propose_meeting_slots" } }, { type: "function", function: { name: "drop_database" } }],
  }, deps);
  assert.deepEqual(calls.generate[0].options.tools.map((tool) => tool.name), ["propose_meeting_slots"]);
  assert.equal(result.degraded, false);
  assert.deepEqual(result.toolCalls.map((call) => call.name), ["propose_meeting_slots"]);
  assert.equal(result.reply, "");
  assert.ok(result.guardrailFlags.includes("tool_speech_suppressed"));
});

test("a turn that is only a tool result does not pay for a knowledge search", async () => {
  const { deps, calls } = fakeDeps();
  await handler.handleBrainChatRequest({
    authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1",
    rawMessages: [
      { role: "user", content: "Pode marcar com o agente?" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "propose_meeting_slots", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c1", content: "1) terça 14h 2) quinta 10h" },
    ],
  }, deps);
  assert.equal(calls.retrieveKnowledge.length, 0);
  assert.equal(calls.generate.length, 1);
});

test("degraded answers never carry tool calls", async () => {
  const { deps } = fakeDeps({ generateThrows: true });
  const result = await handler.handleBrainChatRequest({ authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: VALID_MESSAGES }, deps);
  assert.equal(result.degraded, true);
  assert.deepEqual(result.toolCalls, []);
});

test("the persona's video language maps to instruction language plus spoken language", () => {
  assert.deepEqual(handler.brainLanguagesFromVideoConfig("english"), { language: "english" });
  assert.deepEqual(handler.brainLanguagesFromVideoConfig("portuguese"), { language: "portuguese" });
  assert.deepEqual(handler.brainLanguagesFromVideoConfig("spanish"), { language: "english", spokenLanguage: "spanish" });
  for (const unknown of [undefined, null, "french", "Spanish", 1]) {
    assert.deepEqual(handler.brainLanguagesFromVideoConfig(unknown), {}, String(unknown));
  }
});

test("a Spanish persona hears its fixed lines in Spanish, never in Portuguese", async () => {
  const SPANISH = { ...AGENT, language: "english", spokenLanguage: "spanish" };
  const request = { authorizationHeader: `Bearer ${RAW_SECRET}`, agentIdFromPath: "agent-1", rawMessages: [{ role: "user", content: "¿Cuánto cuesta?" }] };
  const degraded = fakeDeps({ resolveConfig: () => SPANISH, generateThrows: true });
  const fallback = await handler.handleBrainChatRequest(request, degraded.deps);
  assert.equal(fallback.degradedReason, "generation_failed");
  assert.match(fallback.reply, /^Disculpe/);

  const exhausted = fakeDeps({ resolveConfig: () => SPANISH, budget: "exhausted" });
  const capped = await handler.handleBrainChatRequest(request, exhausted.deps);
  assert.match(capped.reply, /^Llegamos al límite/);
  assert.match(capped.reply, /póngase en contacto con el equipo/i);
  assert.doesNotMatch(capped.reply, /contexto|le pido/i);

  const malformed = fakeDeps({ resolveConfig: () => SPANISH });
  assert.match((await handler.handleBrainChatRequest({ ...request, rawMessages: [{ role: "assistant", content: "Hola" }] }, malformed.deps)).reply, /^Disculpe/);

  const healthy = fakeDeps({ resolveConfig: () => SPANISH });
  await handler.handleBrainChatRequest(request, healthy.deps);
  const system = healthy.calls.generate[0].messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
  assert.match(system, /SPOKEN LANGUAGE: this persona speaks SPANISH/);
  assert.match(system, /THE SILVA METHOD|Silva Sales Method/, "instructions are the reviewed English ones");

  const english = fakeDeps({ resolveConfig: () => ({ ...AGENT, language: "english" }) });
  await handler.handleBrainChatRequest(request, english.deps);
  assert.doesNotMatch(english.calls.generate[0].messages.map((message) => message.content).join("\n"), /SPOKEN LANGUAGE/);
});

test("Billion uses only the participant's own priorities for product-choice questions before paid generation", async () => {
  const agent = { ...AGENT, agentName:"Mary", tenantName:"Billion Insurance Group", closerVertical:"life_insurance_qualification", billionAppointment:true };
  for (const [language, prior, question, pattern] of [
    ["portuguese", "Olá", "Quero contratar", /Antes de seguir/],
    ["english", "Hello", "I want a quote", /does not start coverage/],
    ["spanish", "Hola", "Quiero contratar", /no activa/],
    ["portuguese", "Quero parar", "Quero comprar", /encerrar/],
    ["portuguese", "Olá", "Qual o melhor produto para mim?", /data para acabar/],
    ["portuguese", "Não tenho hipoteca", "Qual seria o melhor produto para mim?", /data para acabar/],
    ["english", "I don't have a mortgage", "Which is best for me?", /end date/],
    ["portuguese", "Preciso proteger a hipoteca", "Qual dos dois você recomenda?", /Depois desse prazo/],
    ["portuguese", "Minha renda é variável, tenho orçamento limitado", "Qual é o melhor?", /pagamentos adicionais/],
    ["portuguese", "Quero proteger a família pela vida toda", "Qual é melhor para mim?", /ilustração/],
    ["portuguese", "Já tenho seguro", "O que você recomenda?", /apólice atual/],
    ["english", "I have a mortgage", "Which is best for me?", /after that period/],
    ["spanish", "Mi presupuesto es limitado", "¿Cuál me conviene?", /pagos adicionales/],
    ["portuguese", "Quero parar", "Qual a melhor opção?", /encerrar/],
  ]) {
    const {deps, calls} = fakeDeps({checkBudgetThrows:true});
    const result = await handler.runAuthenticatedBrainTurn({...agent, spokenLanguage:language},{
      rawMessages:[{role:"user", content:prior}, {role:"assistant", content:"hipoteca, orçamento, minha apólice, vida toda"},
        {role:"user",content:question}],
    }, deps);
    assert.match(result.reply, pattern, question);
    assert.deepEqual(result.toolCalls, []);
    assert.equal(result.degraded,false);
    assert.equal(Object.values(calls).flat().length,0);
  }
  const {deps, calls} = fakeDeps();
  await handler.runAuthenticatedBrainTurn({...agent,billionAppointment:undefined},{
    rawMessages:[{role:"user",content:"Qual é o melhor produto para mim?"}],
  },deps);
  assert.equal(calls.generate.length,1);
});

test("Mary pilot uses educational prompts without host data or actions from a live appointment",async()=>{
  const agent = {...AGENT,agentName:"Mary",tenantName:"Billion Insurance Group",closerVertical:"life_insurance_qualification",privateMaryPilot:true};
  const {deps,calls}=fakeDeps();
  const ask = content=>handler.runAuthenticatedBrainTurn(agent,{rawMessages:[{role:"user",content}],
    rawTools:[{type:"function",function:{name:"confirm_meeting_slot"}}]},deps);
  assert.match((await ask("Qual é o melhor produto para mim?")).reply,/data para acabar/);
  const review = await ask("Quero uma cotação");
  assert.match(review.reply,/teste interno/);
  assert.doesNotMatch(review.reply,/Pedir revisão/);
  assert.equal(calls.checkBudget.length,0);
  await ask("Pode explicar o prazo do seguro?");
  assert.equal(calls.checkBudget.length,1);
  assert.equal(calls.generate.length,1);
  assert.deepEqual(calls.generate[0].options?.tools ?? [],[]);
  assert.deepEqual(calls.retrieveKnowledge,[]);
});
