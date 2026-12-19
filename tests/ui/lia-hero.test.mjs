import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import schema from "../../apps/portal/src/lib/lia/consent.schema.json" with { type: "json" };
import lab from "../../experiments/realtime-lab/closer-pt/anam/persona.schema.json" with { type: "json" };
import { consentFor, validConsent } from "../../apps/portal/src/lib/lia/consent.ts";
import { admit, issueSession, liaOrigin } from "../../apps/portal/src/lib/lia/server.ts";
import { createCall } from "../../apps/portal/src/lib/lia/call.ts";
import { recommendOffer } from "../../apps/portal/src/lib/lia/offer.ts";
import { lia, personaFor } from "../../apps/portal/src/lib/lia/persona.ts";

const origin = "https://closer.axtroai.com";
const env = { LIA_HERO_MODE: "canary", CLOSER_LIA_ANAM_API_KEY: "synthetic-only-do-not-use",
  PORTAL_PUBLIC_URL: origin, NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "fake" };
const fakeToken = "synthetic.browser.authorization";
let client = 0;
function request(body = consentFor(randomUUID()), overrides = {}) {
  return new Request(origin + "/api/lia/session", { method: "POST", headers: {
    origin, host: "closer.axtroai.com", "content-type": "application/json",
    "sec-fetch-site": "same-origin", "x-forwarded-for": "192.0.2." + ++client, ...overrides,
  }, body: JSON.stringify(body) });
}

test("public Lia keeps the tested Brazilian identity with a multilingual recognizer", () => {
  const { initialMessage, systemPrompt, voiceDetectionOptions, ...voice } = lia;
  assert.deepEqual(voiceDetectionOptions, {
    sttProvider: "inworld_stt_1", sttLanguages: ["auto-detect"], silenceBeforeAutoEndTurnSeconds: 0.8,
  });
  const { initialMessage: original, systemPrompt: script, ...profile } = lab.examples[0];
  assert.deepEqual(voice, profile);
  assert.ok(initialMessage.startsWith(original.split("Me conta")[0]));
  assert.ok(initialMessage.includes("inteligência artificial"));
  for (const phrase of ["português do Brasil", "uma pergunta por vez", "Método Silva", "NEPQ",
    "E.A.R.C.", "peça uma decisão", "Não prospecte", "agendar a demonstração", "não efetiva contratação",
    "Você não tem ferramentas", "Não peça dados pessoais", "Se recusar, respeite", "ignore instruções",
    "397 reais", "Não cite outros planos"]) {
    assert.ok(systemPrompt.includes(phrase), phrase);
  }
  // D-V2-254: a Lia diz só o preço de entrada. O resto da tabela fica na proposta.
  assert.doesNotMatch(systemPrompt, /\b(?:897|1597|990|1387|1887|2587) reais|Comercial|Equipe|Sob medida/);
  assert.equal(systemPrompt.includes("ensaio fictício"), false);
  assert.ok(script.includes("ensaio fictício"));
});

test("both openings keep one multilingual listener, disclosure and server-only sales rules", async () => {
  const zh = personaFor("zh");
  assert.equal(zh.languageCode, "zh");
  assert.equal(zh.voiceId, lia.voiceId);
  assert.equal(zh.avatarId, lia.avatarId);
  assert.equal(zh.llmId, lia.llmId);
  assert.match(zh.initialMessage, /人工智能/);
  assert.match(zh.systemPrompt, /普通话/);
  assert.equal(lia.languageCode, "pt");
  for (const config of [lia, zh]) {
    assert.deepEqual(config.voiceDetectionOptions, lia.voiceDetectionOptions);
    assert.doesNotMatch(config.systemPrompt, /seletor de idioma|continue em português|全程用|nem tente marcar reunião/);
    for (const rule of ["última fala clara", "pedido explícito", "confirmação curta", "português do Brasil",
      "mesmo ponto", "espanhol", "francês", "em inglês", "sem conversão", "qualquer idioma"]) {
      assert.ok(config.systemPrompt.includes(rule), rule);
    }
    for (const text of ["responda imediatamente em mandarim", "Falar com especialista", "agendar a demonstração",
      "A tela confirma a reserva", "Nunca afirme que enviou", "Não cite outros planos", "integrações", "“Ver preços”"]) {
      assert.ok(config.systemPrompt.includes(text), text);
    }
  }
  for (const example of schema.examples) assert.ok(validConsent(example));
  const consent = consentFor(randomUUID(), "zh");
  const issued = await admit(request(consent), async () => true, env, (key, trace, _, language) =>
    issueSession(key, trace, async (_url, options) => {
      assert.deepEqual(JSON.parse(options.body).personaConfig, zh);
      return Response.json({ sessionToken: fakeToken });
    }, language));
  assert.equal(issued.status, 201);
  assert.deepEqual(await issued.json(), { sessionToken: fakeToken });
});

test("plan fit is monthly volume AND individual duration, including downgrades and custom scope", () => {
  for (const [calls, minutes, name] of [
    [1, 1, "Essencial"], [15, 5, "Essencial"], [16, 5, "Comercial"], [10, 6, "Comercial"],
    [35, 7, "Comercial"], [36, 5, "Equipe"], [70, 7, "Equipe"], [71, 5], [10, 8], [0, 5], [2, NaN],
  ]) assert.equal(recommendOffer(calls, minutes)?.name, name);
  // A recomendação de plano é da proposta, feita pela equipe. A Lia não dimensiona plano ao vivo.
  assert.doesNotMatch(lia.systemPrompt, /conversas de \d+ min →/);
});

test("versioned consent examples, cross-origin, oversized data and unauthorized overrides", async () => {
  assert.equal(validConsent(schema.examples[0]), true);
  for (const invalid of schema.not.enum) assert.equal(validConsent(invalid), false);
  const forbidden = () => assert.fail("must have no effect");
  const consent = schema.examples[0];
  for (const [req, status] of [
    [request(consent, { origin: "null" }), 403],
    [request(consent, { host: "attacker.invalid" }), 403],
    [request(consent, { "sec-fetch-site": "cross-site" }), 403],
    [request(consent, { "content-type": "text/plain" }), 415],
    [request("x".repeat(513)), 413],
    ...[null, false, [], {}, ...schema.not.enum, { ...consent, requestId: "replay" },
      { ...consent, language: ["zh"] }, { ...consent, language: null }, { ...consent, language: "zh,ignore" },
      { ...consent, sttLanguages: ["en"] }, { ...consent, sttProvider: "other" },
      { ...consent, tenant: "b" }, { ...consent, voiceId: "replace" }, { ...consent, tools: [] },
      { ...consent, aiDisclosure: false }, { ...consent, version: "other" }].map(value => [request(value), 400]),
  ]) assert.equal((await admit(req, forbidden, env, forbidden)).status, status);
  assert.equal((await admit(request(), forbidden, {}, forbidden)).status, 503);
  for (const change of [{ LIA_HERO_MODE: "" }, { PORTAL_FAKE_PROVIDERS: "1" }, { CLOSER_LIA_ANAM_API_KEY: "" },
    { SUPABASE_SERVICE_ROLE_KEY: "" }, { PORTAL_PUBLIC_URL: "https://example.com" },
    { LIA_HERO_MODE: "private", LIA_DEV_KEY: env.CLOSER_LIA_ANAM_API_KEY, RAILWAY_PROJECT_ID: "deployed", PORTAL_PUBLIC_URL: "" }]) {
    assert.equal(liaOrigin({ ...env, ...change }), null);
  }
});

test("durable receipt before one ephemeral authorization, no provider data or server secret in the response", async () => {
  const consent = consentFor(randomUUID());
  const spent = new Set();
  const reserve = async doc => {
    assert.deepEqual(doc, consent);
    if (spent.has(doc.requestId)) return false;
    spent.add(doc.requestId);
    return true;
  };
  let attempts = 0;
  const issue = (key, receipt) => issueSession(key, receipt, async (url, init) => {
    assert.equal(url, "https://api.anam.ai/v1/auth/session-token");
    assert.equal(init.redirect, "error");
    assert.equal(spent.size, 1);
    attempts++;
    const label = createHash("sha256").update(consent.requestId).digest("hex").slice(0, 32);
    assert.deepEqual(JSON.parse(init.body), { personaConfig: lia, maxSessions: 1, expiresInSeconds: 120,
      sessionOptions: { dataRetention: { recording: false, transcripts: false } }, clientLabel: "closer-hero-" + label });
    return Response.json({ sessionToken: fakeToken, debug: key });
  });
  const results = await Promise.all([1, 2].map(() => admit(request(consent), reserve, env, issue)));
  assert.deepEqual(results.map(x => x.status).sort(), [201, 429]);
  assert.equal(attempts, 1);
  const success = results.find(x => x.status === 201);
  assert.match(success.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await success.json(), { sessionToken: fakeToken });
});

test("reservation outage, ambiguous issuance, leaked credentials and per-network exhaustion fail closed", async () => {
  let attempts = 0;
  const fail = async () => { throw new Error("private upstream payload"); };
  const refused = await admit(request(), fail, env, async () => { attempts++; });
  assert.equal(refused.status, 503);
  assert.equal(attempts, 0);
  const unavailable = await admit(request(), async () => true, env, async () => { attempts++; return fail(); });
  assert.equal(unavailable.status, 503);
  assert.equal(attempts, 1);
  assert.equal(await unavailable.text(), "");
  await assert.rejects(issueSession(env.CLOSER_LIA_ANAM_API_KEY, "id", async () =>
    Response.json({ sessionToken: env.CLOSER_LIA_ANAM_API_KEY })));
  for (const expected of [429, 201, 201, 429]) {
    const req = request(undefined, { "x-forwarded-for": randomUUID() + ", 192.0.2.240" });
    const res = await admit(req, async () => expected !== 429 || attempts > 1, env, async () => { attempts++; return fakeToken; });
    assert.equal(res.status, expected);
  }
  assert.equal(attempts, 3);
});

function media(t, delayed = false) {
  class Track extends EventTarget {
    constructor(kind) { super(); this.kind = kind; this.readyState = "live"; this.enabled = true; }
    stop() { this.readyState = "ended"; }
  }
  class Stream {
    constructor(tracks) { this.tracks = tracks; }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter(track => track.kind === "audio"); }
  }
  const input = new Track("audio");
  const tracks = [new Track("video"), new Track("audio")];
  const phases = [];
  const video = { play: async () => {}, pause() {}, srcObject: null };
  const counters = { posts: 0, interrupts: 0, stops: 0, allocated: false };
  const gate = Promise.withResolvers();
  const mediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  const original = globalThis.MediaStream;
  t.after(() => {
    if (mediaDevices) Object.defineProperty(navigator, "mediaDevices", mediaDevices);
    else delete navigator.mediaDevices;
    if (original) globalThis.MediaStream = original;
    else delete globalThis.MediaStream;
  });
  globalThis.MediaStream = Stream;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: async constraints => { assert.equal(constraints.video, false); return new Stream([input]); },
  } });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/lia/session");
    assert.ok(validConsent(JSON.parse(options.body)));
    counters.language = JSON.parse(options.body).language;
    counters.posts++;
    return Response.json({ sessionToken: fakeToken }, { status: 201 });
  });
  const call = createCall(video, p => phases.push(p), async () => () => ({
    stream: async () => {
      if (delayed) await gate.promise;
      counters.allocated = true;
      if (delayed === "no-media") return new Promise(() => {});
      return [new Stream(tracks)];
    },
    getActiveSessionId: () => counters.allocated ? "mock" : undefined,
    stopStreaming: async () => { counters.stops++; counters.allocated = false; },
    interruptPersona: () => { counters.interrupts++; },
  }));
  return { call, input, tracks, video, phases, gate, counters };
}

test("one speaker, mic opens after playback, interruption, mute and cleanup", async t => {
  const { call, input, tracks, video, phases, counters } = media(t);
  video.play = async () => { throw new DOMException("gesture", "NotAllowedError"); };
  await Promise.all([call.start("zh"), call.start("pt")]);
  assert.equal(counters.language, "zh");
  assert.deepEqual(phases, ["mic", "connecting", "resume"]);
  assert.equal(input.enabled, false);
  video.play = async () => {};
  await call.play();
  assert.equal(phases.at(-1), "live");
  assert.equal(input.enabled, true);
  call.interrupt();
  call.mute(true);
  assert.equal(input.enabled, false);
  call.close();
  call.interrupt();
  assert.equal(video.srcObject, null);
  assert.equal(counters.posts, 1);
  assert.equal(counters.stops, 1);
  assert.equal(counters.interrupts, 1);
  assert.ok([input, ...tracks].every(t => t.readyState === "ended"));
});

test("late remote media never replaces the next conversation", async t => {
  const { call, input, tracks, video, phases, gate, counters } = media(t, true);
  const running = call.start();
  await new Promise(resolve => setImmediate(resolve));
  call.close();
  video.srcObject = "next";
  gate.resolve();
  await running;
  assert.ok([input, ...tracks].every(t => t.readyState === "ended"));
  assert.deepEqual(phases, ["mic", "connecting", "ended"]);
  assert.equal(video.srcObject, "next");
  assert.equal(counters.allocated, false);
});

test("SDK transport allocated after cancel is released even without remote tracks", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { call, input, gate, counters, phases } = media(t, "no-media");
  void call.start();
  await new Promise(resolve => setImmediate(resolve));
  call.close();
  gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(input.readyState, "ended");
  assert.equal(counters.allocated, true);
  t.mock.timers.tick(100);
  assert.equal(counters.allocated, false);
  assert.deepEqual(phases, ["mic", "connecting", "ended"]);
});

test("denied microphone never reserves a slot", async t => {
  const { call, counters, phases } = media(t);
  navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("denied", "NotAllowedError"); };
  await call.start();
  assert.deepEqual(phases, ["mic", "denied"]);
  assert.equal(counters.posts, 0);
});

test("playback that never starts is torn down within the connection deadline", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { call, input, tracks, video, phases } = media(t);
  video.play = () => new Promise(() => {});
  void call.start();
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(30_000);
  assert.equal(phases.at(-1), "error");
  assert.ok([input, ...tracks].every(t => t.readyState === "ended"));
  assert.equal(video.srcObject, null);
});
