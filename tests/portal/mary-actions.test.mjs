import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as domain from "../../packages/domain/dist/index.js";
import * as tavus from "../../packages/provider-tavus/dist/index.js";
import * as policy from "../../apps/portal/src/lib/closers/mary-policy.ts";
import { parsePortalPublicOrigin } from "../../apps/portal/src/lib/public-origin.ts";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");
const sample = JSON.parse(await read("contracts/examples/valid/life_guest_admission.json"));
const token = "1".repeat(64);
const stop = "2".repeat(64);
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const consent = Object.fromEntries(Object.keys(policy.MARY_DISCLOSURE.purposes).map((name) => [name, true]));
const disclosureHash = domain.sha256Canonical(policy.MARY_DISCLOSURE);
const date = (offset = 60_000) => new Date(Date.now() + offset).toISOString();
const agent = sample.agent_id;
const origin = "https://closer.axtroai.com";
const room = JSON.parse(await read("contracts/examples/valid/private_video_access.json"));
const compiled = ts.transpileModule(await read("apps/portal/src/lib/actions/mary-video.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const load = new vm.Script(`(function (exports, require, process) { ${compiled.outputText} })`).runInThisContext();

function fixture(options = {}) {
  const calls = [];
  const env = {
    BILLION_INSURANCE_TENANT_ID: sample.tenant_id,
    MARY_VIDEO_ENABLED: "true", MARY_VIDEO_TENANT_ID: sample.tenant_id, MARY_VIDEO_AGENT_ID: agent,
    MARY_VIDEO_PERSONA_ID: "pfixture", PORTAL_RUNTIME_BRIDGE_ENABLED: "true",
    TAVUS_API_KEY: "synthetic-only", OPENROUTER_API_KEY: "synthetic-only", PORTAL_PUBLIC_URL: origin, ...options.env,
  };
  const by = (name) => calls.filter(([op]) => op === name).map(([, input]) => input);
  function record(name, input) {
    calls.push([name, input]);
    if (name === options.fail) throw new Error("private error");
  }
  const user = {
    async rpc(name, input) {
      record(name, input);
      const data = name === "portal_tenant_overview"
        ? { provisioned: true, role: "tenant_admin", tenant: { id: sample.tenant_id }, ...options.overview }
        : options.userReceipt ?? true;
      return { data, error: null };
    },
  };
  const service = {
    async rpc(name, input) {
      record(name, input);
      if (by(name).length > 1 || options.block) return { data: null, error: null };
      if (name === "mary_request_review_service") return { data: options.review, error: options.rpcError };
      if (name === "mary_stopped_invitation_service") return options.confirmation ?? { data: true, error: null };
      const data = name === "mary_claim_invitation_service"
        ? { ...sample, accepted_at: date(0), disclosure_hash: input.p_disclosure_hash, ...options.claim }
        : {
          invitation_id: sample.invitation_id, agent_id: agent, tenant_id: sample.tenant_id,
          reservation_id: domain.createUuidV7(), provider_ref: "callfixture", ...options.stop,
        };
      return { data, error: options.rpcError ?? null };
    },
  };
  const modules = new Map([
    ["node:crypto", crypto], ["@axtro/domain", domain],
    ["@axtro/provider-tavus", {
      ...tavus,
      createTavusVideoConversationPort: (input) => tavus.createTavusVideoConversationPort({
        ...input,
        fetchImplementation: async (url) => { record("end", url); return new Response(null, { status: 204 }); },
      }),
    }],
    ["../closers/mary-policy.ts", policy],
    ["../closers/mary-dispatch.ts", {
      async dispatchMaryVideo(receipt, confirmation, personaId) {
        record("dispatch", { receipt, confirmation, personaId });
        return room;
      },
    }],
    ["../paid-effects/index.ts", { async markCleanupPending(...args) { record("cleanup", args); } }],
    ["../public-origin.ts", { portalPublicOrigin: () => parsePortalPublicOrigin(env.PORTAL_PUBLIC_URL) }],
    ["../rate-limit.ts", { isRateLimited(key) { record("limit", key); return key === options.limited; } }],
    ["../supabase/server.ts", { async createClient() { record("user"); return user; } }],
    ["../supabase/service.ts", { createServiceRoleClient() { record("service"); return service; } }],
    ["../telemetry.ts", { logEvent(...args) { record("event", args); } }],
  ]);
  const api = {};
  load(api, (key) => {
    if (!modules.has(key)) throw new Error("unmocked " + key);
    return modules.get(key);
  }, { env });
  return { ...api, by, calls };
}

test("Only an eligible tenant admin can issue a time-bounded link, storing the hash alone", async () => {
  const f = fixture();
  const startsAt = date();
  const issued = await f.issueMaryInvite(agent, startsAt);
  assert.ok(domain.isUuidV7(issued.id));
  const [path, secret] = issued.url.split("#");
  assert.equal(path, origin + "/atendimento/mary");
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.deepEqual(f.by("mary_issue_invitation"), [{
    p_id: issued.id, p_agent_id: agent, p_starts_at: startsAt, p_token_hash: hash("mary:join:" + secret),
  }]);
  assert.equal(JSON.stringify(f.calls).includes(secret), false);
  assert.equal(f.by("service").length, 0);
  for (const options of [
    { env: { BILLION_INSURANCE_TENANT_ID: undefined } }, { env: { BILLION_INSURANCE_TENANT_ID: sample.sponsor_actor_id } },
    { overview: { tenant: { id: sample.sponsor_actor_id } } }, { overview: { role: "operator" } },
    { env: { PORTAL_PUBLIC_URL: "https://unknown.invalid" } }, { limited: "mary:issue" },
    { fail: "mary_issue_invitation" }, { userReceipt: { success: true } },
  ]) assert.equal(await fixture(options).issueMaryInvite(agent, startsAt), null);
});

test("Invalid identifiers and times never reach an invitation writer", async () => {
  const f = fixture();
  for (const when of [date(-1), date(31 * 86_400_000), "2026-06-01", "bad", {}, null]) {
    assert.equal(await f.issueMaryInvite(agent, when), null);
  }
  assert.equal(await f.issueMaryInvite(sample.tenant_id, date()), null);
  assert.equal(await f.revokeMaryInvite(token), false);
  assert.deepEqual(f.calls, []);
});

test("Revoke and guest stop stay available when issuance and entry are disabled", async () => {
  const reservation = domain.createUuidV7();
  const f = fixture({ env: { MARY_VIDEO_ENABLED: "false", MARY_VIDEO_AGENT_ID: undefined }, stop: { reservation_id: reservation } });
  assert.equal(await f.issueMaryInvite(agent, date()), null);
  assert.equal(await f.joinMaryVideo(token, stop, consent, disclosureHash), null);
  assert.deepEqual(f.calls, []);
  assert.equal(await f.revokeMaryInvite(sample.invitation_id), true);
  assert.deepEqual(f.by("mary_revoke_invitation"), [{ p_id: sample.invitation_id }]);
  const denied = fixture({ overview: { role: "operator" } });
  assert.equal(await denied.revokeMaryInvite(sample.invitation_id), false);
  assert.deepEqual(denied.by("mary_revoke_invitation"), []);
  assert.equal(await f.stopMaryVideo(stop), true);
  assert.equal(await f.stopMaryVideo(stop), false);
  assert.deepEqual(f.by("end"), ["https://tavusapi.com/v2/conversations/callfixture/end"]);
  assert.deepEqual(f.by("mary_stop_invitation_service")[0], { p_stop_hash: hash("mary:stop:" + stop) });
  assert.deepEqual(f.by("mary_stopped_invitation_service"), [{
    p_stop_hash: hash("mary:stop:" + stop), p_reservation_id: reservation,
  }]);
  const order = f.calls.map(([op]) => op);
  assert.ok(order.indexOf("end") < order.indexOf("mary_stopped_invitation_service"));
});

test("A stale or absent disclosure cannot claim the invitation", async () => {
  const f = fixture();
  const stale = domain.sha256Canonical({ ...policy.MARY_DISCLOSURE, detail: "outdated" });
  for (const hashShown of [stale, undefined, "", null, [disclosureHash]]) {
    assert.equal(await f.joinMaryVideo(token, stop, consent, hashShown), null);
  }
  assert.deepEqual(f.calls, []);
  assert.equal(await f.joinMaryVideo(token, stop, consent, disclosureHash), room);
});

test("Missing, false, coerced or additional consent fields, bad secrets and disabled configurations fail before claim", async () => {
  const f = fixture();
  for (const key of Object.keys(consent)) {
    for (const value of [false, undefined, "true", 1]) {
      assert.equal(await f.joinMaryVideo(token, stop, { ...consent, [key]: value }, disclosureHash), null);
    }
  }
  for (const fields of [{ ...consent, tenant: "injected" }, {}, [], null]) {
    assert.equal(await f.joinMaryVideo(token, stop, fields, disclosureHash), null);
  }
  for (const key of ["", "1".repeat(63), "g".repeat(64), {}, null]) {
    assert.equal(await f.joinMaryVideo(key, stop, consent, disclosureHash), null);
    assert.equal(await f.joinMaryVideo(token, key, consent, disclosureHash), null);
    assert.equal(await f.stopMaryVideo(key), false);
  }
  assert.equal(await f.joinMaryVideo(token, token, consent, disclosureHash), null);
  assert.deepEqual(f.calls, []);
  const invalidOrigin = fixture({ env: { PORTAL_PUBLIC_URL: "https://unknown.invalid" } });
  assert.equal(await invalidOrigin.joinMaryVideo(token, stop, consent, disclosureHash), null);
  assert.deepEqual(invalidOrigin.by("service"), []);
  for (const env of [{ PORTAL_FAKE_PROVIDERS: "1" }, { TAVUS_API_KEY: undefined }]) {
    const disabled = fixture({ env });
    assert.equal(await disabled.issueMaryInvite(agent, date()), null);
    assert.equal(await disabled.joinMaryVideo(token, stop, consent, disclosureHash), null);
    assert.equal(await disabled.stopMaryVideo(stop), false);
    assert.deepEqual(disabled.by("service"), []);
  }
});

test("One anonymous claim uses the pinned tuple and distinct capability domains", async () => {
  const f = fixture();
  const results = await Promise.all([f.joinMaryVideo(token, stop, consent, disclosureHash), f.joinMaryVideo(token, stop, consent, disclosureHash)]);
  assert.deepEqual(results, [room, null]);
  assert.equal(f.by("dispatch").length, 1);
  assert.equal(f.by("dispatch")[0].personaId, "pfixture");
  assert.deepEqual(f.by("dispatch")[0].confirmation, consent);
  assert.deepEqual(f.by("mary_claim_invitation_service")[0], {
    p_token_hash: hash("mary:join:" + token), p_stop_hash: hash("mary:stop:" + stop),
    p_disclosure_hash: domain.sha256Canonical(policy.MARY_DISCLOSURE),
    p_expected_tenant: sample.tenant_id, p_expected_agent: agent, p_expected_persona: "pfixture",
  });
  assert.deepEqual(f.by("user"), []);
  for (const secret of [token, stop, "synthetic-only", room.meetingToken]) assert.equal(JSON.stringify(f.calls).includes(secret), false);
});

test("No provider dispatch on malformed, stale, cross-account or refused receipts", async () => {
  for (const claim of [
    { tenant_id: domain.createUuidV7() }, { agent_id: domain.createUuidV7() }, { invitation_id: "bad" },
    { sponsor_actor_id: "x" }, { disclosed: true }, { schema_version: "2.1.0" },
    { disclosure_hash: "c".repeat(64) }, { disclosure_version: "other" }, { accepted_at: date(-300_000) }, { accepted_at: "bad" },
  ]) {
    const f = fixture({ claim });
    assert.equal(await f.joinMaryVideo(token, stop, consent, disclosureHash), null);
    assert.deepEqual(f.by("dispatch"), []);
  }
  for (const options of [{ rpcError: {} }, { block: true }, { fail: "service" }, { fail: "mary_claim_invitation_service" }]) {
    const f = fixture(options);
    assert.equal(await f.joinMaryVideo(token, stop, consent, disclosureHash), null);
    assert.deepEqual(f.by("dispatch"), []);
  }
});

test("Fixed and capability-specific limits precede anonymous RPCs", async () => {
  for (const limited of ["mary:join", "mary:join:" + hash("mary:join:" + token), "mary:stop", "mary:stop:" + hash("mary:stop:" + stop)]) {
    const f = fixture({ limited });
    if (limited.startsWith("mary:join")) assert.equal(await f.joinMaryVideo(token, stop, consent, disclosureHash), null);
    else assert.equal(await f.stopMaryVideo(stop), false);
    assert.deepEqual(f.by("service"), []);
  }
});

test("Stop uses only the bound provider reference, retaining uncertain outcomes for reconciliation", async () => {
  for (const options of [{ rpcError: {} }, { block: true }, { stop: { provider_ref: "../other" } }, { stop: { reservation_id: "bad" } }]) {
    const f = fixture(options);
    assert.equal(await f.stopMaryVideo(stop), false);
    assert.deepEqual(f.by("end"), []);
  }
  const f = fixture({ fail: "end" });
  assert.equal(await f.stopMaryVideo(stop), false);
  assert.equal(await f.stopMaryVideo(stop), false);
  assert.equal(f.by("end").length, 1);
  assert.deepEqual(f.by("mary_stopped_invitation_service"), []);
  assert.equal(f.by("cleanup").length, 1);
  const [id, ref, code] = f.by("cleanup")[0];
  assert.ok(domain.isUuidV7(id));
  assert.equal(ref, "callfixture");
  assert.equal(code, "mary_video_stop_unknown");
  assert.doesNotMatch(JSON.stringify(f.by("event")), /callfixture|private error|synthetic-only/);
});

test("An accepted stop still requires an explicit confirmation receipt, without triggering compensation on lost acknowledgement", async () => {
  for (const options of [
    { confirmation: { data: false, error: null } }, { confirmation: { data: true, error: {} } },
    { confirmation: { data: { ok: true }, error: null } }, { fail: "mary_stopped_invitation_service" },
  ]) {
    const f = fixture(options);
    assert.equal(await f.stopMaryVideo(stop), false);
    assert.equal(f.by("end").length, 1);
    assert.equal(f.by("mary_stopped_invitation_service").length, 1);
    assert.deepEqual(f.by("cleanup"), []);
  }
});

test("Mary only acknowledges a verified licensed review after a deliberate confirmation", async () => {
  const review = {
    schema_version:"2.0.0", execution_id:domain.createUuidV7(), intent_id:sample.invitation_id,
    tenant_id:sample.tenant_id, status:"succeeded", provider_id:"mary-licensed-review", attempt:1,
    result_json:'{"requested":true}', error:null, effect_hash:hash("mary-review:v1:" + sample.invitation_id),
    started_at:date(), completed_at:date(61_000),
  };
  const h = fixture({review});
  assert.equal(await h.requestMaryReview(stop, false), null);
  assert.equal(await h.requestMaryReview("wrong", true), null);
  assert.deepEqual(h.calls, []);
  assert.equal(await h.requestMaryReview(stop, true), sample.invitation_id);
  assert.equal(h.by("mary_request_review_service")[0].p_stop_hash, hash("mary:stop:" + stop));
  for (const change of [{status:"failed"}, {tenant_id:agent}, {intent_id:agent}, {result_json:"{}"}, {completed_at:""}]) {
    assert.equal(await fixture({review:{...review,...change}}).requestMaryReview(stop,true), null);
  }
});
