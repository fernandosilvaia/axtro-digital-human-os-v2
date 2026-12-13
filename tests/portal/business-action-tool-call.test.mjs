import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

import ts from "typescript";

import { formatDateTime } from "../../apps/portal/src/lib/format-date.ts";
import { deterministicBusinessActionCommandId } from "../../apps/portal/src/lib/runtime/business-action-command-id.ts";
import { isBusinessActionToolName } from "../../apps/portal/src/lib/runtime/tool-call-names.ts";

/**
 * ADR-041, "O funil ponta a ponta de uma tool call de negócio". Server
 * Action com "use server" + imports por alias @/ -- mesmo mecanismo de
 * calendar-connection.test.mjs/billing-action-runtime.test.mjs:
 * ts.transpileModule + vm.Script com um require fake, porque um import()
 * direto não resolve o alias @/ fora do bundler do Next (confirmado: um
 * import() direto deste arquivo falha com ERR_MODULE_NOT_FOUND antes de
 * qualquer coisa relacionada a esta ADR).
 *
 * deterministicBusinessActionCommandId e isBusinessActionToolName entram
 * REAIS (não fakes) no require mock: são funções puras já cobertas pelos
 * próprios testes unitários delas (business-action-command-id.test.mjs,
 * tool-call-names.test.mjs); usá-las de verdade aqui é o que deixa os
 * testes de replay/commandId-diferente abaixo genuínos, não uma simulação.
 */
const actionSource = await readFile(
  new URL("../../apps/portal/src/lib/actions/business-action-tool-call.ts", import.meta.url),
  "utf8",
);

/**
 * Objetos devolvidos pelo código compilado dentro de vm.runInNewContext vêm
 * de outro realm V8 (outro Object.prototype) -- assert.deepEqual falharia
 * por identidade de protótipo mesmo com o shape idêntico (mesmo aviso já
 * registrado em calendar-connection.test.mjs); comparação por propriedade é
 * o padrão certo aqui.
 */
function assertResult(actual, expected) {
  assert.equal(actual.status, expected.status);
  assert.equal(actual.output, expected.output);
}

const TENANT_ID = "019b0000-0000-7000-8000-000000000001";
const AGENT_ID = "019b0000-0000-7000-8000-000000000002";
const SESSION_ID = "019b0000-0000-7000-8000-000000000003";
const PRESENTER_ID = "019b0000-0000-7000-8000-000000000004";
const GRANT_ID = "019b0000-0000-7000-8000-000000000005";
const LEAD_ID = "019b0000-0000-7000-8000-000000000006";
const PROPOSAL_ID = "019b0000-0000-7000-8000-000000000007";
const RECEIPT_ID = "019b0000-0000-7000-8000-000000000008";
const SLOT_ID = "019b0000-0000-7000-8000-000000000009";
const RESERVATION_ID = "019b0000-0000-7000-8000-00000000000a";
const DEFAULT_PROPOSED_SLOTS = [
  { id: "019b0000-0000-7000-8000-000000000101", startAt: "2026-09-02T13:00:00.000Z", endAt: "2026-09-02T13:30:00.000Z", timezone: "America/Sao_Paulo" },
  { id: "019b0000-0000-7000-8000-000000000102", startAt: "2026-09-02T14:00:00.000Z", endAt: "2026-09-02T14:30:00.000Z", timezone: "America/Sao_Paulo" },
];

function defaultGrant(input) {
  return {
    tenantId: input.tenantId,
    agentId: input.agentId,
    sessionId: input.sessionId,
    presenterId: input.presenterId,
    actionKind: input.actionKind,
    grantId: GRANT_ID,
    generationId: input.generation ?? 0,
    commandFingerprint: "a".repeat(64),
  };
}

function loadBusinessActionToolCall(options = {}) {
  const calls = { fetchOverview: 0, fetchAgents: 0, liveContext: [], admit: [], registerLead: [], proposeMeetingSlots: [], resolveSlot: [], reserveSlot: [], dispatchMeetingReservation: [], requestCheckout: [] };
  const overview = options.overview ?? { provisioned: true, tenant: { id: TENANT_ID } };
  const agents = options.agents ?? [{ id: AGENT_ID }];
  const liveContextResult = options.liveContextResult ?? {
    outcome: "found",
    context: { sessionId: SESSION_ID, presenterId: PRESENTER_ID, generation: 0 },
  };

  const mocks = new Map([
    ["node:crypto", { createHash }],
    ["@/lib/paid-effects", {
      // Fake propositalmente simples (não é o sha256 real de paid-effects/index.ts):
      // só precisa ser determinístico por (commandId, discriminator) para os
      // testes de idempotência abaixo fazerem sentido; a chave real já tem
      // cobertura própria em paid-effect-intents.test.mjs.
      paidEffectIntentKey(commandId, discriminator) {
        return `${commandId}:${discriminator}`;
      },
    }],
    ["@/lib/portal-data", {
      async fetchTenantOverview() {
        calls.fetchOverview += 1;
        return overview;
      },
      async fetchAgents() {
        calls.fetchAgents += 1;
        return agents;
      },
    }],
    ["@/lib/runtime/business-action-command-id", {
      deterministicBusinessActionCommandId,
    }],
    ["@/lib/runtime/tool-call-names", {
      isBusinessActionToolName,
    }],
    ["@/lib/runtime/portal-live-call-context", {
      async resolveLiveBusinessActionCallContext(input) {
        calls.liveContext.push(input);
        return typeof options.liveContext === "function" ? options.liveContext(input) : liveContextResult;
      },
    }],
    ["@/lib/runtime/portal-business-action-bridge", {
      async admitBusinessAction(input) {
        calls.admit.push(input);
        if (typeof options.admit === "function") return options.admit(input, calls.admit.length);
        return options.admissionResult ?? { outcome: "issued", code: "issued", grant: defaultGrant(input) };
      },
      async registerBusinessLead(input) {
        calls.registerLead.push(input);
        if (typeof options.registerLead === "function") return options.registerLead(input);
        return options.registerLeadResult ?? { outcome: "registered", code: "registered", leadId: LEAD_ID };
      },
      async resolveSessionBusinessActionMeetingSlot(input) {
        calls.resolveSlot.push(input);
        if (typeof options.resolveSlot === "function") return options.resolveSlot(input);
        return options.resolveSlotResult ?? { outcome: "found", proposalId: PROPOSAL_ID, slotId: SLOT_ID, startAt: DEFAULT_PROPOSED_SLOTS[0].startAt, endAt: DEFAULT_PROPOSED_SLOTS[0].endAt, timezone: DEFAULT_PROPOSED_SLOTS[0].timezone };
      },
      async reserveBusinessMeetingSlot(input) {
        calls.reserveSlot.push(input);
        if (typeof options.reserveSlot === "function") return options.reserveSlot(input);
        return options.reserveSlotResult ?? {
          outcome: "reserved", code: "reserved", reservationId: RESERVATION_ID, googleEventId: "google-event-1", googleCalendarId: null,
          startAt: DEFAULT_PROPOSED_SLOTS[0].startAt, endAt: DEFAULT_PROPOSED_SLOTS[0].endAt, timezone: DEFAULT_PROPOSED_SLOTS[0].timezone,
        };
      },
      async requestBusinessCheckout(input) {
        calls.requestCheckout.push(input);
        if (typeof options.requestCheckout === "function") return options.requestCheckout(input);
        return options.requestCheckoutResult ?? {
          outcome: "pending_approval", code: "pending_approval", reservationId: RESERVATION_ID, receiptId: RECEIPT_ID, approvalExpiresAt: "2026-09-04T13:00:00.000Z",
        };
      },
    }],
    ["@/lib/google-calendar/propose-meeting-slots", {
      async proposeGoogleCalendarMeetingSlots(input) {
        calls.proposeMeetingSlots.push(input);
        if (typeof options.proposeMeetingSlots === "function") return options.proposeMeetingSlots(input);
        return options.proposeMeetingSlotsResult ?? { outcome: "succeeded", proposalId: PROPOSAL_ID, receiptId: RECEIPT_ID, slots: DEFAULT_PROPOSED_SLOTS };
      },
    }],
    ["@/lib/google-calendar/dispatch-meeting-reservation", {
      async dispatchMeetingReservation(input) {
        calls.dispatchMeetingReservation.push(input);
        if (typeof options.dispatchMeetingReservation === "function") return options.dispatchMeetingReservation(input);
        return options.dispatchMeetingReservationResult ?? {
          outcome: "committed", reservationId: RESERVATION_ID, googleEventId: "google-event-1",
          startAt: DEFAULT_PROPOSED_SLOTS[0].startAt, endAt: DEFAULT_PROPOSED_SLOTS[0].endAt, timezone: DEFAULT_PROPOSED_SLOTS[0].timezone,
        };
      },
    }],
    ["@/lib/format-date", { formatDateTime }],
  ]);

  const compiled = ts.transpileModule(actionSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: "business-action-tool-call.ts",
  }).outputText;
  const moduleObj = { exports: {} };
  const requireMock = (specifier) => {
    const resolved = mocks.get(specifier);
    if (resolved === undefined) throw new Error(`Unexpected business-action-tool-call import: ${specifier}`);
    return resolved;
  };
  const wrapper = new vm.Script(`(function (require, module, exports) { ${compiled}\n})`, {
    filename: "business-action-tool-call.runtime.cjs",
  });
  // NÃO passe Object/Error/String/Date explicitamente aqui: o código
  // compilado faz JSON.parse(...) e depois Object.getPrototypeOf(x) ===
  // Object.prototype (isPlainObject) -- se Object vier do realm de FORA do
  // vm (este processo de teste) mas o objeto vier de dentro (outro realm,
  // criado pelo JSON.parse do PRÓPRIO vm), a comparação falha sempre,
  // mesmo com shape idêntico (confirmado author-side com um repro isolado
  // antes de fixar isto). Sem overrides, o vm auto-popula um conjunto
  // consistente de intrínsecos do MESMO realm; só process, relógio e timers
  // precisam ser injetados (são globais do Node, não da linguagem).
  wrapper.runInNewContext({ process, performance: options.clock ?? performance, setTimeout, clearTimeout })(requireMock, moduleObj, moduleObj.exports);
  return { actions: moduleObj.exports, calls };
}

// ---------------------------------------------------------------------------
// register_lead
// ---------------------------------------------------------------------------

test("register_lead succeeds end to end and returns the literal ADR-041 success text", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "success", output: "Lead registrado." });
  assert.equal(calls.admit.length, 1);
  assert.equal(calls.admit[0].actionKind, "register_lead");
  assert.equal(calls.registerLead.length, 1);
  assert.equal(calls.registerLead[0].contactName, "Ana Prospect");
  assert.equal(calls.registerLead[0].contactEmail, "ana@example.test");
});

test("register_lead accepts a string JSON arguments payload (Tavus sends properties.arguments as a string)", async () => {
  const { actions } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactPhone: "+55 11 90000-0000" }),
  );
  assert.equal(result.status, "success");
});

test("register_lead admission rejection never reaches registerBusinessLead and maps to the Handoff text", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ admissionResult: { outcome: "rejected", code: "denied_purpose_consent" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.registerLead.length, 0);
});

test("register_lead registration rejection maps to the Handoff text", async () => {
  const { actions } = loadBusinessActionToolCall({ registerLeadResult: { outcome: "rejected", code: "grant_expired" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
});

// ---------------------------------------------------------------------------
// propose_meeting_slots
// ---------------------------------------------------------------------------

test("propose_meeting_slots succeeds and returns a formatted, 1-based slot list for the model to read aloud", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "propose_meeting_slots", "tavus-call-1",
    JSON.stringify({ durationMinutes: 30, contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.equal(result.status, "success");
  assert.equal(
    result.output,
    `Horários disponíveis:\nOpção 1: ${formatDateTime(DEFAULT_PROPOSED_SLOTS[0].startAt, DEFAULT_PROPOSED_SLOTS[0].timezone)}\nOpção 2: ${formatDateTime(DEFAULT_PROPOSED_SLOTS[1].startAt, DEFAULT_PROPOSED_SLOTS[1].timezone)}`,
  );
  assert.equal(calls.proposeMeetingSlots.length, 1);
  assert.equal(calls.proposeMeetingSlots[0].grantId, GRANT_ID, "the grant issued by admission must flow into the calendar orchestration, never a fresh/fabricated id");
  assert.equal(calls.proposeMeetingSlots[0].durationMinutes, 30);
  assert.equal(calls.proposeMeetingSlots[0].contactEmail, "ana@example.test");
});

test("propose_meeting_slots is admitted (grant recorded) even when the calendar RPC itself is never reached because it rejects", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ proposeMeetingSlotsResult: { outcome: "rejected", reason: "grant_expired" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "propose_meeting_slots", "tavus-call-1",
    JSON.stringify({ durationMinutes: 30 }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.admit.length, 1, "the grant is still recorded even though the calendar RPC itself rejects");
  assert.equal(calls.admit[0].actionKind, "propose_meeting_slots");
});

for (const outcome of ["not_connected", "no_availability", "reauth_required", "service_unavailable"]) {
  test(`propose_meeting_slots maps a declared "${outcome}" outcome to Handoff -- none of these are retryable by calling propose_meeting_slots again with different arguments`, async () => {
    const { actions } = loadBusinessActionToolCall({ proposeMeetingSlotsResult: { outcome } });
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "propose_meeting_slots", "tavus-call-1",
      JSON.stringify({ durationMinutes: 30 }),
    );
    assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  });
}

// ---------------------------------------------------------------------------
// confirm_meeting_slot
// ---------------------------------------------------------------------------

test("confirm_meeting_slot resolves the model's 1-based slotNumber via the live session (0061) to a real slotId before reserving, then dispatches to Google Calendar and returns the literal confirmed-meeting success text", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "success", output: "Reunião confirmada." });
  assert.equal(calls.resolveSlot.length, 1);
  assert.equal(calls.resolveSlot[0].sessionId, SESSION_ID, "o servidor resolve pela sessao viva, nunca por um proposalId vindo do modelo");
  assert.equal(calls.resolveSlot[0].proposalId, undefined, "o modelo nunca envia proposalId: o contrato da tool nao tem esse campo");
  assert.equal(calls.resolveSlot[0].slotIndex, 0, "slotNumber 1 (o que a agente fala) vira o slot_index 0 do banco");
  assert.equal(calls.reserveSlot.length, 1);
  assert.equal(calls.reserveSlot[0].slotId, SLOT_ID, "the resolved slotId, never the model's raw position, must reach reserveBusinessMeetingSlot");
  assert.equal(calls.reserveSlot[0].proposalId, PROPOSAL_ID, "o proposalId vem do servidor (0061), nunca do modelo");
  assert.equal(calls.reserveSlot[0].contactEmail, "ana@example.test");
  assert.equal(calls.dispatchMeetingReservation.length, 1, "uma reserva reserved/replayed sempre é despachada pro Google -- nunca declara sucesso sozinha");
  assert.equal(calls.dispatchMeetingReservation[0].tenantId, TENANT_ID);
  assert.equal(calls.dispatchMeetingReservation[0].reservationId, RESERVATION_ID, "o reservationId que chega ao dispatch é o que reserveBusinessMeetingSlot devolveu, nunca um id fabricado");
});

test("confirm_meeting_slot treats a replayed reservation the same as a fresh one: dispatchMeetingReservation's own already_committed idempotency also returns the success text, never a fabricated one", async () => {
  const { actions, calls } = loadBusinessActionToolCall({
    reserveSlotResult: { outcome: "replayed", code: "replayed", reservationId: RESERVATION_ID, state: "reserved", googleEventId: null },
    dispatchMeetingReservationResult: { outcome: "already_committed" },
  });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "success", output: "Reunião confirmada." });
  assert.equal(calls.dispatchMeetingReservation.length, 1);
});

for (const outcome of ["in_progress", "not_dispatchable", "not_connected", "ambiguous", "service_unavailable"]) {
  test(`confirm_meeting_slot maps a dispatchMeetingReservation "${outcome}" outcome to Handoff -- the reservation already exists in the database, retrying confirm_meeting_slot would only collide with the same grant`, async () => {
    const { actions, calls } = loadBusinessActionToolCall({
      dispatchMeetingReservationResult: { outcome, ...(outcome === "ambiguous" ? { providerErrorCode: "unknown" } : {}) },
    });
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
      JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
    );
    assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
    assert.equal(calls.dispatchMeetingReservation.length, 1);
  });
}

// Regressão do defeito que tornava esta tool impossível de chamar. O contrato
// anterior exigia proposalId, mas propose_meeting_slots nunca entregava esse id
// ao modelo (o texto de sucesso só traz os horários formatados). O único
// desfecho possível numa call real era o modelo inventar um uuid, cair em
// not_found e a agente voltar a oferecer horários, num loop bem na hora do sim.
// Estes dois testes travam as duas metades da correção: a chamada mínima que o
// modelo consegue de fato produzir tem que ser aceita, e um proposalId enviado
// por engano nunca pode voltar a influenciar a resolução.
test("confirm_meeting_slot é chamável só com o que o modelo realmente tem: a posição que leu em voz alta e o e-mail", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 2, contactEmail: "ana@example.test" }),
  );
  // O que prova a correção é ter CHEGADO na resolução. No contrato antigo,
  // validateConfirmMeetingSlotArgs devolvia null por falta de proposalId, então
  // resolveSlot nunca era chamado e a tool morria como violação de schema antes
  // da admissão. Hoje a reserva genuína segue até o dispatch real pro Google
  // Calendar (fechado nesta mesma revisão) e devolve sucesso de verdade.
  assert.equal(calls.resolveSlot.length, 1, "a resolução acontece no servidor, a partir da sessão viva");
  assert.equal(calls.resolveSlot[0].slotIndex, 1, "slotNumber 2 vira o slot_index 1 do banco");
  assert.equal(calls.reserveSlot.length, 1, "e segue até a reserva, que era inalcançável antes");
  assertResult(result, { status: "success", output: "Reunião confirmada." });
});

test("confirm_meeting_slot ignora um proposalId que o modelo mande por engano: quem escolhe a proposta é o servidor", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, proposalId: "019b0000-0000-7000-8000-0000000000ff", contactEmail: "ana@example.test" }),
  );
  assert.equal(calls.resolveSlot.length, 1);
  assert.equal(calls.resolveSlot[0].proposalId, undefined,
    "um proposalId alucinado nunca pode atravessar a fronteira: a resolução é sempre por (tenant, sessão)");
  assert.equal(calls.reserveSlot[0].proposalId, PROPOSAL_ID,
    "o proposalId que chega em reserve é o que o servidor resolveu, nunca o que o modelo mandou");
  assertResult(result, { status: "success", output: "Reunião confirmada." });
});

test("confirm_meeting_slot maps an unresolved position (0061's anti-oracle not_found) to the retryable text, and never calls reserveBusinessMeetingSlot", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ resolveSlotResult: { outcome: "not_found" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 4, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Esse horário não está mais disponível. Ofereça consultar novos horários com propose_meeting_slots." });
  assert.equal(calls.reserveSlot.length, 0);
});

test("confirm_meeting_slot maps a resolve-layer service_unavailable to Handoff, and never calls reserveBusinessMeetingSlot", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ resolveSlotResult: { outcome: "service_unavailable" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.reserveSlot.length, 0);
});

test("confirm_meeting_slot maps reserveBusinessMeetingSlot's slot_conflict rejection to the retryable text, never dispatching to Google", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ reserveSlotResult: { outcome: "rejected", code: "slot_conflict" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Esse horário não está mais disponível. Ofereça consultar novos horários com propose_meeting_slots." });
  assert.equal(calls.dispatchMeetingReservation.length, 0, "uma reserva rejeitada nunca chega a ser despachada pro Google");
});

test("confirm_meeting_slot maps reserveBusinessMeetingSlot's calendar_not_connected rejection to Handoff, never dispatching to Google", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ reserveSlotResult: { outcome: "rejected", code: "calendar_not_connected" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 1, contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.dispatchMeetingReservation.length, 0, "uma reserva rejeitada nunca chega a ser despachada pro Google");
});

test("confirm_meeting_slot rejects a slotNumber above the table's own 0..49 bound before admission", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 51, contactEmail: "ana@example.test" }),
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
});

// ---------------------------------------------------------------------------
// request_checkout (ADR-040)
// ---------------------------------------------------------------------------

function withCheckoutEnabled(run, enabled) {
  const before = process.env.PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED;
  process.env.PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED = enabled ? "true" : "false";
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (before === undefined) delete process.env.PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED;
      else process.env.PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED = before;
    });
}

test("request_checkout succeeds end to end and returns the dedicated pending-approval text, never a completed-purchase text", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall();
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
      JSON.stringify({ productId: "onboarding_kit" }),
    );
    assertResult(result, { status: "success", output: "Cobrança recebida para aprovação interna. Diga que o link de pagamento chega por e-mail assim que o time confirmar." });
    assert.equal(calls.admit.length, 1);
    assert.equal(calls.admit[0].actionKind, "request_checkout");
    assert.equal(calls.requestCheckout.length, 1);
    assert.equal(calls.requestCheckout[0].productId, "onboarding_kit");
  }, true);
});

test("request_checkout forwards an explicit quantity and contactEmail to the bridge", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall();
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
      JSON.stringify({ productId: "onboarding_kit", quantity: 2, contactEmail: "ana@example.test" }),
    );
    assert.equal(result.status, "success");
    assert.equal(calls.requestCheckout[0].quantity, 2);
    assert.equal(calls.requestCheckout[0].contactEmail, "ana@example.test");
  }, true);
});

test("request_checkout is refused before any admission when PORTAL_BUSINESS_ACTION_CHECKOUT_ENABLED is off, a kill switch independent of the generic bridge flag", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall();
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
      JSON.stringify({ productId: "onboarding_kit" }),
    );
    assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
    assert.equal(calls.admit.length, 0);
    assert.equal(calls.requestCheckout.length, 0);
  }, false);
});

test("request_checkout admission rejection never reaches requestBusinessCheckout and maps to the Handoff text", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall({ admissionResult: { outcome: "rejected", code: "denied_purpose_consent" } });
    const result = await actions.executeBusinessActionToolCall(
      AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
      JSON.stringify({ productId: "onboarding_kit" }),
    );
    assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
    assert.equal(calls.requestCheckout.length, 0);
  }, true);
});

test("request_checkout maps every declared rejection reason (stripe_not_connected, checkout_disabled_for_agent, product_not_found, quantity_out_of_range) to Handoff", async () => {
  await withCheckoutEnabled(async () => {
    for (const code of ["stripe_not_connected", "checkout_disabled_for_agent", "product_not_found", "quantity_out_of_range"]) {
      const { actions } = loadBusinessActionToolCall({ requestCheckoutResult: { outcome: "rejected", code } });
      const result = await actions.executeBusinessActionToolCall(
        AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
        JSON.stringify({ productId: "onboarding_kit" }),
      );
      assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
    }
  }, true);
});

test("request_checkout rejects a malformed productId before admission, never a free-text product/price", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall();
    for (const productId of ["Onboarding_Kit", "1kit", "", "a fancy laptop for $999"]) {
      const result = await actions.executeBusinessActionToolCall(
        AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
        JSON.stringify({ productId }),
      );
      assert.equal(result.status, "error");
    }
    assert.equal(calls.admit.length, 0);
  }, true);
});

test("request_checkout rejects a quantity outside 1..100 before admission", async () => {
  await withCheckoutEnabled(async () => {
    const { actions, calls } = loadBusinessActionToolCall();
    for (const quantity of [0, -1, 1.5, 101]) {
      const result = await actions.executeBusinessActionToolCall(
        AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "request_checkout", "tavus-call-1",
        JSON.stringify({ productId: "onboarding_kit", quantity }),
      );
      assert.equal(result.status, "error");
    }
    assert.equal(calls.admit.length, 0);
  }, true);
});

// ---------------------------------------------------------------------------
// Contexto de sessão / tenant / agente
// ---------------------------------------------------------------------------

test("an agent that does not belong to the tenant never reaches the live call context lookup", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ agents: [{ id: "019b0000-0000-7000-8000-0000000000ff" }] });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.liveContext.length, 0);
});

test("session context not found maps to its own dedicated outcome text and never reaches admission", async () => {
  const { actions, calls } = loadBusinessActionToolCall({ liveContextResult: { outcome: "not_found" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Sessão desta chamada não está pronta para esta ação. Não repita a tentativa; ofereça o handoff." });
  assert.equal(calls.admit.length, 0);
});

test("a terminal session (already ended) also maps to the session-not-found text", async () => {
  const { actions } = loadBusinessActionToolCall({ liveContextResult: { outcome: "session_terminal" } });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.equal(result.output, "Sessão desta chamada não está pronta para esta ação. Não repita a tentativa; ofereça o handoff.");
});

test("the live call context is looked up with the same idempotency discriminator startVideoConversation/startPresentationConversation already use", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "video", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-2",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.equal(calls.liveContext[0].idempotencyKey, "019b0000-0000-7000-8000-0000000000c1:tavus:video");
  assert.equal(calls.liveContext[1].idempotencyKey, "019b0000-0000-7000-8000-0000000000c1:tavus:presentation");
});

// ---------------------------------------------------------------------------
// Argumentos: parse e schema
// ---------------------------------------------------------------------------

test("a malformed JSON string argument never reaches admission and maps to Handoff", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    "{not valid json",
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.admit.length, 0);
});

test("an argument outside the register_lead schema (missing contactName) never reaches admission", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactEmail: "ana@example.test" }),
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
  assert.equal(calls.admit.length, 0);
});

test("register_lead with neither contactEmail nor contactPhone is a schema violation, not an internal exception", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect" }),
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
});

test("propose_meeting_slots rejects a durationMinutes outside the closed enum before admission", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "propose_meeting_slots", "tavus-call-1",
    JSON.stringify({ durationMinutes: 20 }),
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
});

test("confirm_meeting_slot rejects slotNumber 0, which is below the 1-based contract, before admission", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "tavus-call-1",
    JSON.stringify({ slotNumber: 0, contactEmail: "ana@example.test" }),
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
});

test("a toolName that is not a business action name is treated defensively as Handoff (dispatcher already filters this in practice)", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "next_slide", "tavus-call-1", "{}",
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
});

// ---------------------------------------------------------------------------
// Idempotência: mesmo tool_call_id replaya, tool_call_id novo deriva outro commandId
// ---------------------------------------------------------------------------

test("the same tool_call_id always derives the same admission commandId (a Daily data channel retry replays, never duplicates)", async () => {
  const { actions, calls } = loadBusinessActionToolCall({
    admit(input, callNumber) {
      return { outcome: callNumber === 1 ? "issued" : "replayed", code: callNumber === 1 ? "issued" : "replayed", grant: defaultGrant(input) };
    },
  });
  const first = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "same-tool-call-id",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  const second = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "same-tool-call-id",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.equal(first.status, "success");
  assert.equal(second.status, "success");
  assert.equal(calls.admit.length, 2);
  assert.equal(calls.admit[0].commandId, calls.admit[1].commandId, "same tool_call_id must derive the same admission commandId");
});

test("a genuinely new tool_call_id derives a genuinely different admission commandId", async () => {
  const { actions, calls } = loadBusinessActionToolCall();
  await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tool-call-a",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tool-call-b",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.notEqual(calls.admit[0].commandId, calls.admit[1].commandId);
});

test("achado de revisão de segurança: uma segunda tool call CONCORRENTE pro mesmo (tenant, sessão, ação), com um tool_call_id NOVO, nunca admite um segundo grant/lead enquanto a primeira ainda está em voo", async () => {
  // Simula exatamente o cenário do achado: o timeout interno de 8s dispara
  // "Handoff" pro modelo enquanto admitBusinessAction/registerBusinessLead da
  // tentativa original ainda não terminaram no servidor -- o modelo, seguindo
  // a doutrina de handoff, emite um tool_call_id NOVO pra tentar de novo. Sem
  // o lock em voo, isso admitiria um segundo grant com um commandFingerprint
  // diferente (toolCallId entra na derivação) e gravaria um segundo lead.
  let releaseFirstAdmit;
  const firstAdmitGate = new Promise((resolve) => { releaseFirstAdmit = resolve; });
  const { actions, calls } = loadBusinessActionToolCall({
    async admit(input, callNumber) {
      if (callNumber === 1) await firstAdmitGate; // trava a primeira tentativa em voo até o teste liberar
      return { outcome: "issued", code: "issued", grant: defaultGrant(input) };
    },
  });

  const firstCall = actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tool-call-original",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  // Espera até a primeira tentativa realmente ter entrado em admitBusinessAction
  // (não só ter sido despachada) antes de disparar a "retentativa" concorrente,
  // pra reproduzir com precisão a janela de corrida real.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.admit.length, 1);

  const retryCall = actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tool-call-retry",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );

  // Enquanto a primeira tentativa segue travada, a segunda (mesmo tenant/
  // sessão/ação, tool_call_id diferente) NUNCA deve ter iniciado sua própria
  // admissão -- ela está esperando o resultado da primeira, não abrindo uma
  // segunda janela de escrita concorrente.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.admit.length, 1, "a segunda tentativa não pode ter chamado admitBusinessAction enquanto a primeira ainda está em voo");
  assert.equal(calls.registerLead.length, 0, "nenhum lead pode ter sido registrado ainda -- a primeira tentativa continua bloqueada");

  releaseFirstAdmit();
  const [firstResult, retryResult] = await Promise.all([firstCall, retryCall]);

  assertResult(firstResult, { status: "success", output: "Lead registrado." });
  assertResult(retryResult, { status: "success", output: "Lead registrado." });
  assert.equal(calls.admit.length, 1, "só UMA admissão para o (tenant,sessão,ação) inteiro, mesmo com dois tool_call_id distintos concorrentes");
  assert.equal(calls.registerLead.length, 1, "só UM lead registrado -- o achado da revisão de segurança descrevia exatamente uma duplicação aqui");
});

test("a concurrent confirmation shares the receipt only with the same arguments and live call context", async () => {
  let generation = 0;
  let presenterId = PRESENTER_ID;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { actions, calls } = loadBusinessActionToolCall({
    liveContext: () => ({ outcome: "found", context: { sessionId: SESSION_ID, presenterId, generation } }),
    async admit(input) {
      await gate;
      return { outcome: "issued", code: "issued", grant: defaultGrant(input) };
    },
  });
  const args = { slotNumber: 1, contactEmail: "ana@example.test" };
  const confirm = (id, input = args, mode = "presentation") => actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", mode, "confirm_meeting_slot", id, JSON.stringify(input),
  );
  const original = confirm("call-original");
  const retry = confirm("call-retry", { contactEmail: args.contactEmail, slotNumber: args.slotNumber });
  const conflicts = [
    confirm("call-other-slot", { ...args, slotNumber: 2 }),
    confirm("call-original", { ...args, contactEmail: "other@example.test" }),
    confirm("call-other-mode", args, "video"),
  ];
  // Let each call resolve the live context before changing it. Admission is still blocked.
  await new Promise((resolve) => setImmediate(resolve));
  generation = 1;
  conflicts.push(confirm("new-generation"));
  await new Promise((resolve) => setImmediate(resolve));
  generation = 0;
  presenterId = "019b0000-0000-7000-8000-00000000000b";
  conflicts.push(confirm("other-presenter"));
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const [first, replay, ...rejected] = await Promise.all([original, retry, ...conflicts]);
  assertResult(first, { status: "success", output: "Reunião confirmada." });
  assertResult(replay, first);
  assert.deepEqual(rejected.map((result) => result.status), conflicts.map(() => "error"));
  for (const result of rejected) assert.match(result.output, /^Ação indisponível/);
  assert.equal(calls.admit.length, 1);
  assert.deepEqual(calls.resolveSlot.map(({ slotIndex }) => slotIndex), [0]);
  assert.equal(calls.dispatchMeetingReservation.length, 1);
});

// ---------------------------------------------------------------------------
// Timeout interno
// ---------------------------------------------------------------------------

test("a live context arriving after the timeout cannot start an admission or a write", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { actions, calls } = loadBusinessActionToolCall({
    clock: { now: () => 0 },
    async liveContext() {
      await gate;
      return { outcome: "found", context: { sessionId: SESSION_ID, presenterId: PRESENTER_ID, generation: 0 } };
    },
  });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "late-live-context",
    JSON.stringify({ contactName: "Ana", contactEmail: "one@example.test" }), { timeoutMs: 10 },
  );
  assert.equal(result.status, "error");
  assert.equal(calls.liveContext.length, 1);
  assert.equal(calls.admit.length, 0);
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.admit.length, 0);
  assert.equal(calls.registerLead.length, 0);
});

test("admission checks elapsed time even when the timer callback has not run yet", async () => {
  let now = 0;
  const { actions, calls } = loadBusinessActionToolCall({
    clock: { now: () => now },
    liveContext() {
      now = 8_000;
      return { outcome: "found", context: { sessionId: SESSION_ID, presenterId: PRESENTER_ID, generation: 0 } };
    },
  });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "confirm_meeting_slot", "late-timer",
    JSON.stringify({ slotNumber: 1, contactEmail: "qa@example.test" }),
  );
  assert.equal(result.status, "error");
  assert.equal(calls.admit.length, 0);
  assert.equal(calls.dispatchMeetingReservation.length, 0);
});

test("a timeout leaves the lock with the pending write until it completes, then releases it", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { actions, calls } = loadBusinessActionToolCall({
    clock: { now: () => 0 },
    async registerLead() {
      await gate;
      return { outcome: "registered", code: "registered", leadId: LEAD_ID };
    },
  });
  const send = (id, email, timeoutMs) => actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", id,
    JSON.stringify({ contactName: "Ana", contactEmail: email }), { timeoutMs },
  );
  const first = await send("first", "one@example.test", 1);
  assert.equal(first.status, "error");
  assert.equal(calls.registerLead.length, 1);
  const retry = send("repeat", "one@example.test");
  const conflict = send("other-contact", "two@example.test");
  await new Promise((resolve) => setImmediate(resolve));
  release();
  assert.equal((await retry).status, "success");
  assert.equal((await conflict).status, "error");
  assert.equal(calls.registerLead.length, 1);
  assert.equal((await send("new-intent", "two@example.test")).status, "success");
  assert.equal(calls.registerLead.length, 2);
});

test("an internal timeout always resolves to the Handoff category, never leaves the tool call unanswered", async () => {
  const { actions } = loadBusinessActionToolCall({
    liveContext: () => new Promise(() => {}), // never resolves
  });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
    { timeoutMs: 15 },
  );
  assertResult(result, { status: "error", output: "Ação indisponível agora. Ofereça transferir para o time humano, com a doutrina de handoff já definida." });
});

test("a rejected/thrown dependency never crashes the caller -- it still resolves to a declared tool_result", async () => {
  const { actions } = loadBusinessActionToolCall({
    liveContext: () => { throw new Error("boom"); },
  });
  const result = await actions.executeBusinessActionToolCall(
    AGENT_ID, "019b0000-0000-7000-8000-0000000000c1", "presentation", "register_lead", "tavus-call-1",
    JSON.stringify({ contactName: "Ana Prospect", contactEmail: "ana@example.test" }),
  );
  assert.equal(result.status, "error");
  assert.equal(typeof result.output, "string");
});

test("private Mary cannot dispatch a business action from a forged client event", async()=>{
  const prior=process.env.MARY_PILOT_AGENT_ID;
  try {
    process.env.MARY_PILOT_AGENT_ID=AGENT_ID;
    const {actions,calls}=loadBusinessActionToolCall();
    const res=await actions.executeBusinessActionToolCall(AGENT_ID,"019b0000-0000-7000-8000-0000000000c1","presentation","register_lead","call","{}");
    assert.equal(res.status,"error");
    assert.deepEqual(calls.liveContext,[]);
    assert.deepEqual(calls.admit,[]);
  } finally {
    if (prior===undefined) delete process.env.MARY_PILOT_AGENT_ID;
    else process.env.MARY_PILOT_AGENT_ID=prior;
  }
});
