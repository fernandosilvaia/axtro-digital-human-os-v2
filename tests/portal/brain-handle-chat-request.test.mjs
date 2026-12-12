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
