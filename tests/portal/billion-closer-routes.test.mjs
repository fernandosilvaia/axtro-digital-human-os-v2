import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

import * as admission from "../../apps/portal/src/lib/closers/billion-admission.ts";
import * as chat from "../../apps/portal/src/lib/closers/billion-chat.ts";
import * as store from "../../apps/portal/src/lib/closers/billion-store.ts";
import * as bodyReader from "../../apps/portal/src/lib/http/read-bounded-body.ts";

const AGENT = { tenantId: "0198a000-0000-7000-8000-0000000000a1", agentId: "0198a000-0000-7000-8000-0000000000b1",
  personaId: "persona", agentName: "Bia", tenantName: "Conta de teste" };
const RECEIPT = { valid: true, reason: "ok", agentId: AGENT.agentId };
const ROOM = { conversationId: "room-1", conversationUrl: "https://example.invalid/room-1" };
const REPLAY = { outcome: "replayed", state: "committed", reservationId: "slot-1", providerRef: ROOM.conversationId,
  providerUrl: ROOM.conversationUrl, customerDeliveryState: "held" };
const env = { OPENROUTER_API_KEY: "local", TAVUS_API_KEY: "local",
  BILLION_CLOSER_SERVICE_SECRET: "s".repeat(48), BILLION_CLOSER_ADMISSION_KEY: "k".repeat(48) };

// O parser, a assinatura, a leitura limitada e o mapeamento dos recibos são os de produção.
// Só os pontos de integração recebem fakes. Nenhuma requisição sai do processo.
const routes = new Map();
for (const name of ["chat", "video-session"]) {
  const url = new URL(`../../apps/portal/src/app/api/closers/billion/${name}/route.ts`, import.meta.url);
  const { outputText } = ts.transpileModule(await readFile(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  routes.set(name, new vm.Script(`(function (require, exports) { ${outputText}\n})`, { filename: url.pathname }));
}

function issue() {
  return admission.issueAdmission(admission.parseAdmissionRequest({
    accountRef: "account-test", language: "portuguese", interest: "crm",
    disclosure: { acknowledged: true, version: admission.BILLION_DISCLOSURE_VERSION },
  }), env.BILLION_CLOSER_ADMISSION_KEY);
}

async function invoke(name, { receipt = RECEIPT, agent = AGENT, reservation = REPLAY, issued = issue(), ledger = {}, persist = true, cleanup = true } = {}) {
  const calls = [];
  const client = {
    async rpc(rpc, args) {
      assert.equal(args.p_id, issued.admission.id);
      if (rpc === "portal_check_billion_closer_admission_service") {
        calls.push("check");
        if (receipt instanceof Error) throw receipt;
        return { data: receipt, error: null };
      }
      assert.equal(rpc, "portal_reserve_billion_closer_video_service");
      calls.push("quota");
      return { data: { outcome: reservation.outcome === "reserved" ? "reserved" : "already" }, error: null };
    },
  };
  const modules = {
    "next/server": { NextResponse: Response },
    "@/lib/closers/billion-admission": admission,
    "@/lib/closers/billion-chat": chat,
    "@/lib/closers/billion-store": store,
    "@/lib/closers/billion-server": { billionCloserEnabled: () => true, resolveBillionAgent: async () => agent },
    "@/lib/http/read-bounded-body": bodyReader,
    "@/lib/supabase/service": { createServiceRoleClient: () => client, ServiceRoleUnavailableError: class extends Error {} },
    "@/lib/rate-limit": { isRateLimited: () => false },
    "@/lib/telemetry": { logEvent() {}, logError(code) { calls.push(code); } },
    "@axtro/provider-openrouter": { createOpenRouterTextGenerationPort: () => ({}) },
    "@/lib/brain/handle-chat-request": {
      async runAuthenticatedBrainTurn(brainAgent, _request, operations) {
        assert.equal(brainAgent.agentId, AGENT.agentId);
        assert.equal(await operations.checkBudget(AGENT.tenantId), "allowed");
        await operations.retrieveKnowledge(AGENT.tenantId, "Como funciona?");
        return { reply: "Resposta de teste", degraded: false, guardrailFlags: [] };
      },
    },
    "@/lib/ai-budget/reservations": {
      configuredOpenRouterGenerationModel: () => "fake", aiProviderRequestScope: () => "scope",
      stableAiUsageIdempotencyKey: () => "key",
      async beginAiUsage(input) {
        calls.push(["budget", input.tenantId, input.agentId]);
        return { allowed: true, reservation: { state: "reserved" } };
      },
    },
    "@/lib/knowledge": {},
    "@/lib/brain/knowledge-retrieval": {
      async retrieveBrainKnowledge(input) { calls.push(["knowledge", input.tenantId, input.agentId]); return []; },
    },
    "@axtro/provider-tavus": {
      VideoProviderError: class extends Error {},
      isTrustedTavusConversationUrl: (url) => url === ROOM.conversationUrl,
      createTavusVideoConversationPort: () => ({
        async createConversation() { calls.push("create"); return ROOM; },
        async endConversation(id) { calls.push(["end", id]); },
      }),
    },
    "@/lib/paid-effects": {
      isPaidEffectCommandId: (id) => id === issued.admission.id,
      paidEffectIntentKey: (id) => id, retryReleasedProviderEffect: (_input, result) => result,
      async beginProviderEffect(input) {
        calls.push(["effect", input.tenantId, input.agentId]);
        assert.equal(input.relatedRef, issued.admission.id);
        if (ledger.row) {
          // A 0080 recusa um replay se a referência persistida mudou.
          assert.equal(ledger.key, input.idempotencyKey);
          assert.equal(ledger.row.relatedRef, input.relatedRef);
          return ledger.row;
        }
        ledger.key = input.idempotencyKey;
        ledger.row = { ...reservation, relatedRef: input.relatedRef };
        return ledger.row;
      },
      providerCorrelationLabel: () => "label",
      async commitProviderEffectOrCompensate(id, provider, providerRef, _terminate, providerUrl, relatedRef) {
        assert.equal(id, ledger.row.reservationId);
        assert.equal(provider, "tavus");
        // Mesmo coalesce(p_related_ref, related_ref) da 0040.
        const persistedRef = relatedRef ?? ledger.row.relatedRef;
        assert.equal(persistedRef, ledger.row.relatedRef);
        ledger.row = { ...ledger.row, outcome: "replayed", state: "committed", providerRef, providerUrl, relatedRef: persistedRef };
        calls.push("commit");
      },
      async compensateCommittedProviderEffect(input) {
        if (!cleanup) throw new Error("cleanup failed");
        await input.terminate();
      },
      async markCleanupPending(slot, ref) { calls.push(["cleanup", slot, ref]); },
    },
    "@/lib/transcripts/register": {
      async prepareTavusWebhookCallback() { calls.push("bind"); return { callbackUrl: "https://example.invalid/hook" }; },
      async registerTranscriptPlaceholder(...args) { calls.push(["persist", ...args]); return persist; },
    },
  };
  const actions = {};
  routes.get(name).runInNewContext({ process: { env } })((path) => {
    assert.ok(Object.hasOwn(modules, path), path);
    return modules[path];
  }, actions);
  const request = new Request("https://example.invalid/", {
    method: "POST", headers: { authorization: "Bearer " + env.BILLION_CLOSER_SERVICE_SECRET },
    body: JSON.stringify({ admission: issued.token, messages: [{ role: "user", content: "Como funciona?" }] }),
  });
  const response = await actions.POST(request);
  return { status: response.status, body: await response.json(), calls };
}

for (const route of routes.keys()) {
  test(route + " bloqueia a troca de agente antes de reserva, conhecimento e provedor", async () => {
    const agent = { ...AGENT, agentId: "0198a000-0000-7000-8000-0000000000b2", tenantId: "0198a000-0000-7000-8000-0000000000a2" };
    assert.deepEqual(await invoke(route, { agent }), { status: 401, body: { error: "admission_invalid" }, calls: ["check"] });
  });

  test(route + " bloqueia recibo incompleto, indisponível, expirado ou revogado", async () => {
    for (const receipt of [{ valid: true, reason: "ok" }, new Error("offline")]) {
      assert.deepEqual(await invoke(route, { receipt }), { status: 503, body: { error: "closer_unavailable" }, calls: ["check"] });
    }
    for (const reason of ["expired", "revoked"]) {
      assert.deepEqual(await invoke(route, { receipt: { valid: false, reason } }), {
        status: 401, body: { error: reason === "expired" ? "admission_expired" : "admission_invalid" }, calls: ["check"],
      });
    }
  });
}

test("chat mantém o agente admitido ao reservar e recuperar conhecimento", async () => {
  assert.deepEqual(await invoke("chat"), {
    status: 200, body: { reply: "Resposta de teste", degraded: false },
    calls: ["check", ["budget", AGENT.tenantId, AGENT.agentId], ["knowledge", AGENT.tenantId, AGENT.agentId]],
  });
});

const reserved = ["check", "quota", ["effect", AGENT.tenantId, AGENT.agentId]];
const persisted = ["persist", AGENT.tenantId, AGENT.agentId, "video", ROOM.conversationId];
const delivered = { url: ROOM.conversationUrl, conversationId: ROOM.conversationId };

test("vídeo cria e registra uma sala, depois recupera a mesma sala sem novo despacho", async () => {
  const reservation = { ...REPLAY, outcome: "reserved", state: "reserved", providerRef: null, providerUrl: null };
  const issued = issue();
  const ledger = {};
  assert.deepEqual(await invoke("video-session", { reservation, issued, ledger }), {
    status: 200, body: delivered, calls: [...reserved, "bind", "create", "commit", persisted],
  });
  for (const customerDeliveryState of ["held", "activated"]) {
    ledger.row.customerDeliveryState = customerDeliveryState;
    assert.deepEqual(await invoke("video-session", { reservation: ledger.row, issued, ledger }), {
      status: 200, body: { ...delivered, replayed: true },
      calls: customerDeliveryState === "held" ? [...reserved, persisted] : reserved,
    });
  }
});

test("vídeo não entrega nem recria sala sem estado válido ou URL confiável", async () => {
  for (const overrides of [
    { providerUrl: null }, { providerRef: null }, { customerDeliveryState: "voided" }, { customerDeliveryState: null },
    { state: "provider_in_flight" }, { state: "completed" }, { state: "cleanup_pending" }, { state: "unknown" },
  ]) {
    assert.deepEqual(await invoke("video-session", { reservation: { ...REPLAY, ...overrides } }), {
      status: 503, body: { error: "closer_unavailable" }, calls: reserved,
    });
  }
  assert.deepEqual(await invoke("video-session", { reservation: { ...REPLAY, providerUrl: "https://other.invalid/" } }), {
    status: 502, body: { error: "provider_unavailable" }, calls: reserved,
  });
});

test("vídeo preserva a sala em uso se o recibo do histórico falhar no replay", async () => {
  const reservation = { ...REPLAY, outcome: "reserved", state: "reserved", providerRef: null, providerUrl: null };
  const issued = issue();
  const ledger = {};
  assert.equal((await invoke("video-session", { reservation, issued, ledger })).status, 200);
  assert.deepEqual(await invoke("video-session", { reservation: ledger.row, issued, ledger, persist: false }), {
    status: 503, body: { error: "persistence_failed" }, calls: [...reserved, persisted],
  });
  assert.deepEqual(await invoke("video-session", { reservation: ledger.row, issued, ledger }), {
    status: 200, body: { ...delivered, replayed: true }, calls: [...reserved, persisted],
  });
});

test("vídeo compensa criação inicial sem histórico e mantém limpeza pendente em falha", async () => {
  const reservation = { ...REPLAY, outcome: "reserved", state: "reserved", providerRef: null, providerUrl: null };
  for (const cleanup of [true, false]) {
    const expected = cleanup ? [["end", ROOM.conversationId]] : [
      ["cleanup", REPLAY.reservationId, ROOM.conversationId], "billion_closer_video_compensation_failed",
    ];
    assert.deepEqual(await invoke("video-session", { reservation, persist: false, cleanup }), {
      status: 503, body: { error: "persistence_failed" }, calls: [...reserved, "bind", "create", "commit", persisted, ...expected],
    });
  }
});
