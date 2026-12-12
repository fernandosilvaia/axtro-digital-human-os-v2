import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

import * as tavus from "../../packages/provider-tavus/dist/index.js";
import * as effects from "../../apps/portal/src/lib/paid-effects/index.ts";
import * as deck from "../../apps/portal/src/lib/presentation/life-deck.ts";
import { createPortalChannelRuntimeBridge } from "../../apps/portal/src/lib/runtime/portal-channel-runtime-bridge.ts";
import * as history from "../../apps/portal/src/lib/transcripts/register.ts";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");
const receipt = JSON.parse(await read("contracts/examples/valid/life_guest_admission.json"));
const consent = { disclosure: true, essentialProcessing: true, recording: true, transcription: true, behavioralAnalysis: true, visualAnalysis: true };
const access = JSON.parse(await read("contracts/examples/valid/private_video_access.json"));
const room = access.url;
test("private video never falls back to a face without a PAL", async () => {
  let requests = 0;
  const adapter = tavus.createTavusVideoConversationPort({
    apiKey: "synthetic-only", fetchImplementation: async () => { requests++; throw new Error("unexpected network"); },
  });
  await assert.rejects(adapter.createConversation({
    privateRoom: true, replicaId: "rfixture", conversationName: "Mary", conversationalContext: "test",
  }), /configured PAL/);
  assert.equal(requests, 0);
});
const program = ts.transpileModule(await read("apps/portal/src/lib/closers/mary-dispatch.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const load = new vm.Script(`(function (exports, require, process) { ${program.outputText} })`).runInThisContext();

// Real runtime, ledger and provider adapter. No network or database connections.
function fixture(options = {}) {
  const calls = [];
  const logs = [];
  const requests = [];
  let reserved = false;
  const db = {
    async rpc(name, input) {
      const op = name.slice("portal_".length, -"_service".length);
      calls.push({ op, input });
      if (op === options.fail) throw new Error("fixture failed");
      let data = true;
      switch (op) {
        case "runtime_channel_status":
          data = { enabled: input.p_capability !== options.disabled };
          break;
        case "admit_runtime_channel":
          data = { outcome: options.admission ?? "issued", sessionId: input.p_session_id, grantId: input.p_admission_id, generation: 0 };
          break;
        case "consume_runtime_channel_grant":
          data = { outcome: options.consume ?? "acquired" };
          break;
        case "begin_provider_effect":
          data = {
            outcome: reserved ? "replayed" : "reserved", state: "reserved", reservationId: input.p_reservation_id,
            customerDeliveryState: "held", maxDurationSeconds: 600, ...options.reservation,
          };
          reserved = true;
          break;
        case "bind_tavus_webhook_capability":
          data = { acquired: true, capabilityExpiresAt: "2099-01-01T00:00:00Z", state: "provider_in_flight" };
          break;
        case "commit_provider_effect": data = { committed: true }; break;
        case "register_provider_transcript": data = { ok: true, replayed: false }; break;
      }
      return { data, error: null };
    },
  };
  const bridge = createPortalChannelRuntimeBridge({ rpc: db, env: { PORTAL_RUNTIME_BRIDGE_ENABLED: "true" } });
  const ledger = { ...effects };
  for (const method of ["beginProviderEffect", "releaseProviderEffect", "commitProviderEffectOrCompensate",
    "fenceProviderFailure", "markCleanupPending", "voidUnleasedBillingUsage", "reconcileProviderEffect"]) {
    ledger[method] = (...args) => effects[method](...args, db);
  }
  ledger.compensateCommittedProviderEffect = (input) => effects.compensateCommittedProviderEffect(input, ledger);
  const fetchImplementation = async (url, init) => {
    const op = url.endsWith("/end") ? "end" : "create";
    calls.push({ op });
    if (op === options.fail) throw new Error("ambiguous outcome");
    if (op === "end") return new Response(null, { status: 204 });
    requests.push(JSON.parse(init.body));
    return Response.json({
      conversation_id: "synthetic-appointment", conversation_url: options.room ?? room,
      meeting_token: Object.hasOwn(options, "meetingToken") ? options.meetingToken : access.meetingToken,
    });
  };
  const modules = new Map([
    ["server-only", {}],
    ["@axtro/provider-tavus", {
      ...tavus,
      createTavusVideoConversationPort: (config) => tavus.createTavusVideoConversationPort({ ...config, fetchImplementation }),
    }],
    ["../presentation/life-deck.ts", deck],
    ["../runtime/portal-channel-runtime-bridge.ts", bridge],
    ["../paid-effects/index.ts", ledger],
    ["../transcripts/register.ts", {
      prepareTavusWebhookCallback: (id) => history.prepareTavusWebhookCallback(id, db, { PORTAL_FAKE_PROVIDERS: "1" }),
      registerTranscriptPlaceholder: (...args) => options.noHistory ? false : history.registerTranscriptPlaceholder(...args, db),
    }],
    ["../telemetry.ts", { logEvent: (...args) => logs.push(args) }],
  ]);
  const api = {};
  load(api, (key) => {
    if (!modules.has(key)) throw new Error("Unmocked " + key);
    return modules.get(key);
  }, { env: options.env ?? {} });
  return {
    calls, requests, logs,
    run: (confirmation = consent, persona = "pfixture") =>
      api.dispatchMaryVideo({ ...receipt, accepted_at: new Date().toISOString() }, confirmation, persona, "synthetic-only"),
    input: (op) => calls.find((call) => call.op === op)?.input,
    order: () => calls.map((call) => call.op),
  };
}

test("Mary grants one visitor admission before reservation, binds the room and persists history before delivery", async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), access);
  assert.deepEqual(f.order(), [
    "runtime_channel_status", "admit_runtime_channel", "begin_provider_effect", "runtime_channel_status",
    "consume_runtime_channel_grant", "bind_tavus_webhook_capability", "create", "commit_provider_effect",
    "runtime_channel_status", "bind_runtime_provider_channel", "register_provider_transcript",
  ]);
  const admission = f.input("admit_runtime_channel");
  assert.equal(admission.p_actor_id, receipt.sponsor_actor_id);
  assert.equal(admission.p_disclosure_hash, receipt.disclosure_hash);
  assert.equal(admission.p_disclosure_version, receipt.disclosure_version);
  assert.equal(admission.p_disclosure_language, "pt-BR");
  assert.equal(admission.p_optional_consents.length, 4);
  for (const evidence of [admission.p_essential_consent, ...admission.p_optional_consents]) {
    assert.equal(evidence.subjectRef, "life-guest:" + receipt.invitation_id);
  }
  const reservation = f.input("begin_provider_effect");
  assert.equal(reservation.p_idempotency_key, effects.paidEffectIntentKey(receipt.invitation_id, "tavus:mary-life"));
  assert.equal(reservation.p_related_ref, receipt.invitation_id);
  assert.equal(reservation.p_max_duration_seconds, 600);
  assert.equal(f.input("commit_provider_effect").p_related_ref, receipt.invitation_id);
  assert.equal(f.input("bind_runtime_provider_channel").p_provider_url, room);
  assert.equal(f.input("register_provider_transcript").p_tenant_id, receipt.tenant_id);
  const [request] = f.requests;
  assert.equal(request.require_auth, true);
  assert.equal(request.max_participants, 2);
  assert.equal(request.pal_id, "pfixture");
  assert.equal(Object.hasOwn(request, "persona_id"), false);
  assert.equal(Object.hasOwn(request, "replica_id"), false);
  assert.equal(request.custom_greeting, deck.billionLifePresentation().greeting);
  assert.match(request.custom_greeting, /assistente de IA da Billion Insurance Group/);
  assert.doesNotMatch(deck.maryPresentation("portuguese").greeting, /Billion/);
  assert.equal(request.conversational_context, deck.billionLifePresentation().context);
  assert.deepEqual(request.properties.languages, ["pt"]);
  assert.equal(request.properties.max_call_duration, 600);
  assert.match(request.callback_url, /capability=/);
  assert.equal(JSON.stringify(request).includes(receipt.invitation_id), false);
  assert.doesNotMatch(JSON.stringify(f.logs), /capability|synthetic-only|daily\.co/);
  assert.equal(JSON.stringify([f.logs, f.calls, f.requests]).includes(access.meetingToken), false);
});

test("Mary refuses a missing purpose, invalid persona, or simulated environment before spending", async () => {
  for (const key of Object.keys(consent)) {
    const f = fixture();
    assert.equal(await f.run({ ...consent, [key]: false }), null);
    assert.deepEqual(f.calls, []);
  }
  for (const [env, persona] of [[{}, ""], [{ PORTAL_FAKE_PROVIDERS: "1" }, "pfixture"]]) {
    const f = fixture({ env });
    assert.equal(await f.run(consent, persona), null);
    assert.deepEqual(f.calls, []);
  }
});

test("Mary never discloses an existing room or retries an uncertain dispatch", async () => {
  const f = fixture();
  const rooms = await Promise.all([f.run(), f.run()]);
  assert.equal(rooms.filter(Boolean).length, 1);
  assert.equal(f.requests.length, 1);
  assert.equal(f.order().includes("end"), false);
  for (const options of [
    { admission: "replayed" }, { disabled: "channel_admission" }, { reservation: { outcome: "capped" } },
    { reservation: { outcome: "blocked_unknown" } }, { reservation: { customerDeliveryState: "voided" } },
    { reservation: { maxDurationSeconds: 601 } },
    { reservation: { outcome: "replayed", state: "committed", providerUrl: room, providerRef: "existing" } },
    { fail: "bind_tavus_webhook_capability" },
  ]) {
    const blocked = fixture(options);
    assert.equal(await blocked.run(), null);
    assert.equal(blocked.order().includes("create"), false);
    assert.equal(blocked.order().includes("end"), false);
    assert.equal(blocked.order().includes("release_provider_effect"), false);
  }
});

test("Only pre-dispatch denial releases the fresh reservation", async () => {
  for (const options of [{ disabled: "provider_dispatch" }, { consume: "replayed" }]) {
    const f = fixture(options);
    assert.equal(await f.run(), null);
    assert.equal(f.input("release_provider_effect").p_evidence, "not_dispatched");
    assert.equal(f.order().includes("create"), false);
  }
  const f = fixture({ fail: "create" });
  assert.equal(await f.run(), null);
  assert.equal(f.order().at(-1), "mark_provider_effect_unknown");
  assert.equal(f.order().includes("release_provider_effect"), false);
});

test("Missing or malformed private access compensates a known room without persisting a credential", async () => {
  for (const options of [
    { meetingToken: undefined }, { meetingToken: "x".repeat(15) }, { meetingToken: "x".repeat(8193) },
    { meetingToken: "bad prefix:" + access.meetingToken }, { room: room + "?t=" + access.meetingToken },
    { room: room + "#" + access.meetingToken }, { room: room + "x".repeat(513) }, { room: room + "/nested" },
    { room: "https://untrusted.daily.co/room" }, { room: "" },
  ]) {
    const f = fixture(options);
    assert.equal(await f.run(), null);
    assert.equal(f.input("commit_provider_effect")?.p_provider_url, null);
    assert.equal(f.order().filter((op) => op === "end").length, 1);
    assert.equal(f.order().includes("bind_runtime_provider_channel"), false);
    assert.equal(f.order().includes("register_provider_transcript"), false);
    assert.equal(JSON.stringify([f.logs, f.calls]).includes(access.meetingToken), false);
  }
});

test("A missing commit, binding or history receipt compensates once, even on cleanup failure", async () => {
  for (const options of [
    { fail: "commit_provider_effect" }, { fail: "bind_runtime_provider_channel" }, { noHistory: true },
    { noHistory: true, fail: "end" }, { noHistory: true, fail: "mark_provider_effect_cleanup_pending" },
  ]) {
    const f = fixture(options);
    assert.equal(await f.run(), null);
    assert.equal(f.order().filter((op) => op === "end").length, 1);
    assert.ok(f.order().includes("mark_provider_effect_cleanup_pending"));
    assert.equal(f.order().includes("void_unleased_billing_usage"), options.fail !== "commit_provider_effect");
    assert.equal(f.order().includes("reconcile_provider_effect"), !["end", "mark_provider_effect_cleanup_pending"].includes(options.fail));
    assert.equal(f.order().includes("release_provider_effect"), false);
  }
});
