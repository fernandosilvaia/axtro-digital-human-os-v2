import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createLab, openPrivateRoom } from "./server.mjs";
import { readAnamKey } from "./infisical.mjs";
import admission from "./admission.schema.json" with { type: "json" };
import session from "./session.schema.json" with { type: "json" };
import profile from "./persona.schema.json" with { type: "json" };

const [local, real] = admission.examples;
const pin = "synthetic-pin-only";
const key = "synthetic-api-only";
const fake = { live: true, key, pin, sdk: () => "", request: async () => Response.json({ sessionToken: "fake-token-never-valid" }) };

const project = "55555555-5555-4555-8555-555555555555";

test("Infisical uses only the dedicated dev path, without inherited overrides or shell", () => {
  const bytes = Buffer.from(key + "\n");
  let invocation;
  assert.equal(readAnamKey(() => project + "\n", (...args) => {
    invocation = args;
    return { status: 0, stdout: bytes };
  }), key);
  const [cmd, args, options] = invocation;
  assert.equal(cmd, "/opt/homebrew/bin/infisical");
  assert.deepEqual(args.slice(0, 6), ["secrets", "get", "ANAM_API_KEY", "--plain", "--projectId", project]);
  for (const flag of ["--profile=axtro-closer-lia", "--domain=https://app.infisical.com", "--env=dev",
    "--path=/lia-anam", "--include-imports=false", "--secret-overriding=false", "--expand=false",
    "--silent", "--telemetry=false"]) assert.ok(args.includes(flag));
  assert.deepEqual(options.stdio, ["ignore", "pipe", "ignore"]);
  assert.deepEqual(Object.keys(options.env).sort(), ["HOME", "NO_COLOR", "PATH"]);
  assert.equal(options.shell, undefined);
  assert.equal(options.cwd, "/");
  assert.equal(options.timeout, 10000);
  assert.equal(options.maxBuffer, 4096);
  assert.ok(!JSON.stringify(invocation).includes(key));
  assert.ok(bytes.every(n => n === 0));
});

test("Missing project and CLI failures stop before opening a room and redact diagnostics", () => {
  for (const value of ["", "latest", project + " --env=prod"]) {
    let called = false;
    assert.throws(() => readAnamKey(() => value, () => { called = true; }), /Infisical/);
    assert.equal(called, false);
  }
  for (const run of [
    () => { throw new Error(key); },
    () => ({ status: null, error: new Error(key), stdout: Buffer.from(key) }),
    () => ({ status: 1, stdout: Buffer.from(key) }),
    ...["", "\n", " ", key + "\n" + key, key + " ", key + "\0", "x".repeat(2049)]
      .map(value => () => ({ status: 0, stdout: Buffer.from(value) })),
  ]) {
    assert.throws(() => readAnamKey(() => project, run),
      err => /Infisical/.test(err.message) && !err.message.includes(key));
  }
});

test("Incomplete Infisical mode rejects inherited credentials before listening", () => {
  for (const flags of [[], ["--live"], ["--open"]]) {
    const result = spawnSync(process.execPath, ["server.mjs", "--infisical", ...flags], {
      cwd: new URL(".", import.meta.url), encoding: "utf8", timeout: 3500,
      env: { ANAM_API_KEY: key, ANAM_LAB_PIN: pin },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Infisical/);
    assert.ok(!result.stderr.includes(key));
  }
});

function launcherFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), "lia-mac-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyFileSync(new URL("./Abrir.command", import.meta.url), join(dir, "Abrir.command"));
  mkdirSync(join(dir, "node_modules"));
  return dir;
}

test("Mac shortcut requires SDK first, then uses vault without debug logging or prompts", { skip: process.platform !== "darwin" }, t => {
  const cwd = launcherFolder(t);
  const launchMac = () => spawnSync("/bin/zsh", ["-fc", `
    node() {
      if [[ $1 == "-e" ]]; then return 0; fi
      [[ "$*" == "server.mjs --live --open --infisical" ]] || exit 2
      [[ -z "$(env | grep -E '^(ANAM_|NODE_)')" ]] || exit 3
      exit 0
    }
    source ./Abrir.command --infisical`], {
    cwd, env: { PATH: "/usr/bin:/bin", ANAM_API_KEY: key, NODE_DEBUG: "child_process",
      NODE_DEBUG_NATIVE: "*", NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_USE_ENV_PROXY: "1",
      NODE_EXTRA_CA_CERTS: "/does-not-exist", NODE_OPTIONS: "--trace-warnings" }, encoding: "utf8", input: "",
  });
  const missing = launchMac();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /SDK/);
  writeFileSync(join(cwd, "node_modules/anam.js"), "");
  const run = launchMac();
  assert.equal(run.status, 0);
  assert.ok(!(run.stdout + run.stderr).includes(key));
});

test("Mac launcher transfers just one key privately and refuses an empty entry", { skip: process.platform !== "darwin" }, t => {
  const cwd = launcherFolder(t);
  writeFileSync(join(cwd, "node_modules/anam.js"), "");
  const run = input => spawnSync("/bin/zsh", ["-fc", `
    node() {
      if [[ $1 == "-e" ]]; then return 0; fi
      [[ "$*" == "server.mjs --live --open" ]] || return 1
      [[ -z "$(env | grep '^ANAM_')" ]] || return 1
      [[ "$(cat)" == "${key}" ]] || return 1
    }
    source ./Abrir.command --live`], {
    cwd, env: { PATH: "/usr/bin:/bin" }, encoding: "utf8", input,
  });
  const ok = run(key + "\n");
  assert.equal(ok.status, 0);
  assert.ok(!(ok.stdout + ok.stderr).includes(key));
  assert.equal(run("\n").status, 1);
});

test("Mac opens only the fixed local origin, carrying the disposable fragment by stdin", () => {
  const token = "a".repeat(64);
  const run = (file, args, options) => {
    assert.equal(file, "/usr/bin/osascript");
    assert.deepEqual(args, ["-"]);
    assert.equal(options.input, `open location "http://127.0.0.1:43210/#${token}"\n`);
    assert.deepEqual(options.stdio, ["pipe", "ignore", "ignore"]);
    assert.deepEqual(Object.keys(options.env), ["PATH"]);
    return { status: 0 };
  };
  assert.ok(openPrivateRoom(43210, token, run));
  assert.equal(openPrivateRoom(43210, token, () => ({ status: null })), false);
  for (const [port, code] of [[0, token], ["43210", token], [43210, token + '"'], [43210, token + '\n'], [43210, key]]) {
    assert.equal(openPrivateRoom(port, code, assert.fail), false);
  }
});

async function launch(t, config) {
  const server = createLab(config);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = "http://127.0.0.1:" + server.address().port;
  const post = (data, extra) => fetch(origin + "/session", {
    method: "POST", body: JSON.stringify(data),
    headers: { origin, "sec-fetch-site": "same-origin", "content-type": "application/json",
      "x-lab": "closer-pt", "x-lab-pin": pin, ...extra },
  });
  return { origin, post };
}

test("local even when configured, denies unsupported modes and replay", async t => {
  assert.throws(() => createLab({ live: true, pin }));
  assert.throws(() => createLab({ live: true, key }));
  const { origin, post } = await launch(t, { key, pin, request: () => assert.fail() });
  assert.equal((await fetch(origin + "/sdk.js")).status, 404);
  assert.equal((await post(real)).status, 400);
  assert.deepEqual(await (await post(local)).json(), session.examples[0]);
  assert.equal((await post(local)).status, 409);
});

test("single atomic admission, authorized request only", async t => {
  let sent;
  const pending = Promise.withResolvers();
  const { post, origin } = await launch(t, {
    ...fake, request(url, opts) {
      assert.equal(url, "https://api.anam.ai/v1/auth/session-token");
      assert.equal(opts.headers.Authorization, "Bearer " + key);
      assert.equal(opts.redirect, "error");
      sent = JSON.parse(opts.body);
      return pending.promise;
    },
  });
  const html = await (await fetch(origin)).text();
  assert.ok(!html.includes(key) && !html.includes(pin));
  for (const body of [...admission.not.enum, local, { ...real, microphone: false }, { ...real, price: 1 }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((await post("x".repeat(600))).status, 413);
  for (const extra of [{ origin: "null" }, { "sec-fetch-site": "cross-site" }, { "x-lab-pin": "" }, { "x-lab": "" }]) {
    assert.equal((await post(real, extra)).status, 403);
  }
  assert.equal(sent, undefined);
  const first = post(real);
  const second = post(real);
  assert.equal((await Promise.race([first, second])).status, 409);
  pending.resolve(await fake.request());
  const ok = (await Promise.all([first, second])).find(r => r.ok);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.deepEqual(await ok.json(), { mode: "anam", seconds: 120, sessionToken: "fake-token-never-valid" });
  assert.equal(sent.maxSessions, 1);
  assert.equal(sent.expiresInSeconds, 120);
  assert.equal(sent.personaConfig.maxSessionLengthSeconds, 120);
  assert.equal(sent.personaConfig.type, "ephemeral");
  assert.equal(sent.personaConfig.name, "Lia");
  assert.match(sent.personaConfig.initialMessage, /^Oi, eu sou a Lia, assistente de inteligência artificial da Axtro/);
  assert.match(sent.personaConfig.systemPrompt, /português do Brasil/);
  assert.equal(sent.personaConfig.avatarId, "071b0286-4cce-4808-bee2-e642f1062de3");
  assert.equal(sent.personaConfig.languageCode, "pt");
  assert.deepEqual(sent.sessionOptions.dataRetention, { recording: false, transcripts: false });
});

test("Lia is explicit at runtime, without the saved draft or client-controlled persona settings", async t => {
  let sent;
  const config = { ...fake, request(_, options) { sent = JSON.parse(options.body); return fake.request(); } };
  assert.throws(() => createLab({ ...config, personaId: project }));
  const { origin, post } = await launch(t, config);
  assert.equal((await post({ ...real, personaConfig: profile.examples[0] })).status, 413);
  for (const override of [{ personaId: project }, { personaConfig: { languageCode: "en" } }, ...profile.not.enum]) {
    assert.equal((await post({ ...real, ...override })).status, 400);
  }
  assert.equal(sent, undefined);
  assert.equal((await fetch(origin + "/persona.schema.json")).status, 404);
  assert.equal((await post(real)).status, 200);
  assert.deepEqual(sent.personaConfig, profile.examples[0]);
  assert.equal(sent.personaConfig.type, "ephemeral");
  assert.equal(sent.personaConfig.personaId, undefined);
  assert.equal(sent.personaConfig.skipGreeting, false);
  assert.equal(sent.personaConfig.uninterruptibleGreeting, true);
  assert.equal(sent.personaConfig.voiceId, "b0dbe83a-9e24-5366-9963-3bde3979900d");
  assert.equal(sent.personaConfig.directorNotes.presetStyle, "warm");
  assert.match(sent.clientLabel, /^lia-pt-br-[a-f0-9-]{36}$/);
  assert.equal((await post(real)).status, 409);
});

test("custom Anam avatar is server-only and never changes the voice, identity or consent", async t => {
  const avatarId = "effd6e38-7cec-4e6b-8607-9b69e5d19650";
  for (const invalid of ["", null, 0, [avatarId], "a".repeat(32), avatarId + " ", "https://example.org"]) {
    assert.throws(() => createLab({ ...fake, avatarId: invalid }), /Configuração incompleta/);
  }
  assert.throws(() => createLab({ ...fake, key: avatarId, avatarId }));
  assert.throws(() => createLab({ ...fake, pin: avatarId, avatarId }));
  assert.throws(() => createLab({ ...fake, pin: key }));
  let sent;
  const { origin, post } = await launch(t, {
    ...fake, avatarId, request(_, options) {
      sent = JSON.parse(options.body);
      return fake.request();
    },
  });
  assert.equal((await post({ ...real, avatarId })).status, 400);
  assert.equal(sent, undefined);
  assert.ok(!(await (await fetch(origin)).text()).includes(avatarId));
  assert.deepEqual(await (await post(real)).json(), { mode: "anam", seconds: 120, sessionToken: "fake-token-never-valid" });
  assert.equal(sent.personaConfig.avatarId, avatarId);
  assert.equal(sent.personaConfig.name, "Lia");
  assert.equal(sent.personaConfig.voiceId, "b0dbe83a-9e24-5366-9963-3bde3979900d");
  assert.deepEqual(sent.sessionOptions.dataRetention, { recording: false, transcripts: false });
  assert.equal((await post(real)).status, 409);
});

test("wrong codes exhaust the attempt budget and unused admissions expire", async t => {
  const { post } = await launch(t, fake);
  for (let i = 0; i < 3; i++) assert.equal((await post(real, { "x-lab-pin": "wrong-code-for-test" })).status, 403);
  assert.equal((await post(real)).status, 409);
  t.mock.timers.enable({ apis: ["Date"], now: new Date() });
  const next = await launch(t, fake);
  t.mock.timers.tick(300_001);
  assert.equal((await next.post(real)).status, 409);
});

test("no retries or error leaks after failure", async t => {
  for (const request of [async () => { throw new Error(key); }, async () => Response.json({ sessionToken: key }),
    async () => Response.json({ sessionToken: "prefix." + key })]) {
    const { post } = await launch(t, { ...fake, request });
    const r = await post(real);
    assert.equal(r.status, 502);
    assert.equal(await r.text(), "");
    assert.equal((await post(real)).status, 409);
  }
});

const stub = `
  window.anam = {
    AnamEvent: { CONNECTION_CLOSED: "close", CONNECTION_ESTABLISHED: "open", SESSION_READY: "session" },
    createClient: () => ({
      addListener(type, fn) { if (type === "session") window.fireSession = fn; },
      getActiveSessionId() { return "910aa076-0521-4800-ab93-97ccacbf1d41"; },
      muteInputAudio() { window.muted = window.caseName !== "mute"; return {isMuted:window.muted}; },
      unmuteInputAudio() {
        window.unmuted = true;
        if (window.caseName === "unmute") return {isMuted:true};
        window.inputTrack.enabled = true;
        return {isMuted:false};
      },
      async stream(stream) {
        window.inputTrack = stream.getAudioTracks()[0];
        window.startedMuted = window.muted && !window.inputTrack.enabled && window.inputTrack !== window.micTrack;
        if (window.caseName === "leak") window.inputTrack.enabled = true;
        const out = window.responseStream;
        if (window.caseName !== "no-video") {
          const canvas = document.createElement("canvas");
          out.addTrack(canvas.captureStream(5).getVideoTracks()[0]);
        }
        if (window.greet) window.greet();
        return [out];
      },
      interruptPersona() { window.interrupted = true; },
      async stopStreaming() { window.stopped = true; }
    })
  };
`;

test("Chromium • local script, voice consent, interrupt, cleanup, denial, failed playback", async t => {
  const { chromium } = createRequire(new URL("../../../../apps/portal/package.json", import.meta.url))("@playwright/test");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    if (route.request().url().startsWith("http://127.0.0.1:")) return route.continue();
    errors.push("external request");
    return route.abort();
  });
  const { origin } = await launch(t);
  await page.goto(origin);
  assert.ok(await page.isDisabled("#start"));
  await page.check("#consent");
  await page.click("#start");
  await page.click("#objection");
  assert.match(await page.innerText("#line"), /experiência/);
  await page.click("#interrupt");
  assert.match(await page.innerText("#line"), /interrompida/);
  await page.click("#end");
  assert.ok(await page.isDisabled("#start"));
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.clock.install();
  for (const scenario of ["ok", "auto", "denied", "playback", "late", "reject", "silent", "no-video", "mute", "leak", "unmute", "blocked", "no-confirm"]) {
    let requests = 0;
    const config = { ...fake, sdk: () => stub, request: () => { requests++; return fake.request(); } };
    const automatic = scenario === "auto";
    const code = automatic ? "b".repeat(64) : pin;
    const { origin } = await launch(t, { ...config, pin: code });
    await page.goto(origin + (automatic ? "/#" + code : "/"));
    if (automatic) {
      assert.equal(page.url(), origin + "/");
      assert.equal(await page.locator("#pin").count(), 0);
      assert.ok(!(await page.content()).includes(code));
      assert.ok(!(await page.content()).includes(key));
      assert.equal(await page.isChecked("#consent"), false);
      assert.equal(await page.isChecked("#mic"), false);
      assert.equal(await page.isChecked("#cost"), false);
      assert.equal(requests, 0);
    }
    await page.evaluate(s => {
      window.elapsed = 0;
      window.caseName = s;
      performance.now = () => 1000 + window.elapsed;
      navigator.mediaDevices.getUserMedia = async () => {
        if (s === "denied") throw new Error();
        const ctx = window.audio = new AudioContext();
        await ctx.resume();
        const stream = ctx.createMediaStreamDestination().stream;
        window.micTrack = stream.getAudioTracks()[0];
        const output = ctx.createMediaStreamDestination();
        window.responseStream = output.stream;
        if (s !== "silent") window.greet = () => {
          const sine = ctx.createOscillator();
          sine.connect(output);
          sine.start(ctx.currentTime + .05);
          sine.stop(ctx.currentTime + .6);
        };
        if (s === "late") return new Promise(resolve => { window.resume = () => resolve(stream); });
        return stream;
      };
      HTMLMediaElement.prototype.play = async () => {
        if (s === "playback") throw new Error();
        if (s === "blocked" && !window.retry) {
          window.retry = true;
          throw new DOMException("blocked","NotAllowedError");
        }
      };
    }, scenario);
    await page.check("#consent");
    await page.check("#mic");
    if (!automatic) await page.fill("#pin", pin);
    assert.ok(await page.isDisabled("#start"));
    await page.check("#cost");
    await page.click("#start");
    if (scenario === "blocked") {
      await page.click("#resume-audio");
      assert.ok(await page.evaluate(() => !window.micTrack.enabled && !window.unmuted));
    }
    if (["ok", "auto", "reject", "unmute", "blocked"].includes(scenario)) {
      await page.waitForSelector("#confirm-language:enabled");
      assert.equal(await page.evaluate(() => window.startedMuted && !window.micTrack.enabled && !window.unmuted), true);
      assert.ok(await page.isDisabled("#interrupt"));
      await page.click(scenario === "reject" ? "#reject-language" : "#confirm-language");
      if (scenario === "reject" || scenario === "unmute") {
        assert.ok(await page.isHidden("#rating"));
        assert.equal(await page.innerText("#timings"), "");
        if (scenario === "reject") assert.ok(await page.evaluate(() => !window.unmuted));
      } else assert.ok(await page.evaluate(() => window.micTrack.enabled && window.unmuted));
    }
    if (scenario === "silent" || scenario === "no-confirm") {
      if (scenario === "silent") {
        await page.locator("#status").filter({hasText:"Ouça a apresentação"}).waitFor();
        assert.ok(await page.isDisabled("#confirm-language"));
      } else await page.waitForSelector("#confirm-language:enabled");
      await page.clock.fastForward(21000);
      await page.evaluate(() => document.querySelector("#confirm-language").click());
      assert.ok(await page.evaluate(() => !window.unmuted && window.inputTrack.readyState === "ended"));
      assert.ok(await page.isHidden("#rating"));
      assert.equal(await page.innerText("#timings"), "");
    }
    if (scenario === "ok" || scenario === "blocked") {
      await page.click("#interrupt");
      assert.ok(await page.evaluate(() => window.interrupted));
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    }
    if (automatic) {
      await page.waitForSelector("text=Microfone ligado.");
      assert.equal(await page.innerText("#session-ref"), "Sessão Anam · 910aa076");
      await page.evaluate(() => window.fireSession("aaaaaaaa-0000-4000-bbbb-000000000000"));
      assert.equal(await page.innerText("#session-ref"), "Sessão Anam · 910aa076");
      assert.match(await page.innerText("#timings"), /Aguardando/);
      assert.ok(await page.isHidden("#rating"));
      await page.evaluate(() => { window.elapsed = 60000; });
      await page.click("#end");
      await page.evaluate(() => window.fireSession("bbbbbbbb-0000-4000-aaaa-000000000000"));
      assert.equal(await page.innerText("#session-ref"), "Sessão Anam · 910aa076");
      assert.ok(await page.isVisible("#rating"));
      assert.match(await page.innerText("#estimate"), /60 s.*Se todo.*Starter.*US\$ 0,16.*consumo real/);
      assert.ok(await page.isDisabled("#start"));
    }
    if (scenario === "late") {
      await page.waitForFunction(() => !!window.resume);
      await page.click("#end");
      await page.evaluate(() => window.resume());
    }
    await page.waitForSelector("text=Para repetir, abra Conversar.command.");
    assert.equal(requests, ["denied", "late"].includes(scenario) ? 0 : 1);
    if (!requests) assert.equal(await page.innerText("#estimate"), "");
    if (scenario !== "denied") {
      assert.ok(await page.evaluate(() => window.micTrack.readyState === "ended"));
      await page.evaluate(() => window.audio.close());
    }
    if (requests) assert.ok(await page.evaluate(() => window.stopped));
  }
  {
    const { origin } = await launch(t, fake);
    await page.goto(origin);
    await page.evaluate(() => { Date.now = () => Number.MAX_SAFE_INTEGER; });
    await page.check("#consent");
    assert.match(await page.innerText("#status"), /entrada expirou/);
    assert.ok(await page.isDisabled("#start"));
    assert.ok(await page.isDisabled("#mic"));
  }
  // Two synthetic streams, no devices or speaker output. Exercise the real Web Audio meter.
  {
    const { origin } = await launch(t, {
      ...fake, pin: "c".repeat(64), sdk: () => stub,
    });
    await page.goto(origin + "/#" + "c".repeat(64));
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = window.signals = new AudioContext();
        await ctx.resume();
        const microphone = ctx.createMediaStreamDestination();
        const remote = ctx.createMediaStreamDestination();
        window.responseStream = remote.stream;
        window.greet = () => {
          const sine = ctx.createOscillator();
          sine.connect(remote);
          sine.start(ctx.currentTime + .05);
          sine.stop(ctx.currentTime + .45);
        };
        window.sendSignals = () => {
          const start = ctx.currentTime + .1;
          for (const [dest, offset] of [[microphone, .8], [remote, 1.9]]) {
            const sine = ctx.createOscillator();
            sine.connect(dest);
            sine.start(start + offset);
            sine.stop(start + offset + .4);
          }
        };
        return microphone.stream;
      };
      HTMLMediaElement.prototype.play = async () => {};
    });
    for (const name of ["consent", "mic", "cost"]) await page.check("#" + name);
    await page.click("#start");
    await page.click("#confirm-language");
    await page.waitForSelector("text=Microfone ligado.");
    await page.evaluate(() => window.sendSignals());
    await page.waitForFunction(() => document.querySelector("#timings").textContent.endsWith(" ms"));
    const gap = Number((await page.innerText("#timings")).match(/(\d+) ms$/)[1]);
    assert.ok(gap >= 450 && gap <= 950, "expected a pause around 700 ms");
    await page.click("#end");
    await page.evaluate(() => window.signals.close());
    assert.equal(await page.inputValue("#naturalness"), "");
  }
  if (existsSync(new URL("node_modules/anam.js", import.meta.url))) {
    const { origin } = await launch(t, { ...fake, sdk: undefined });
    await page.goto(origin);
    await page.addScriptTag({ url: "/sdk.js" });
    assert.ok(await page.evaluate(() => {
      const data = btoa(JSON.stringify({ type: "ephemeral", accountId: "simulation-only" }));
      const client = window.anam.createClient("fake." + data + ".invalid", { metrics: { disableClientMetrics: true } });
      return window.anam.AnamEvent.CONNECTION_CLOSED && window.anam.AnamEvent.CONNECTION_ESTABLISHED &&
        ["stream", "stopStreaming", "interruptPersona", "addListener", "muteInputAudio", "unmuteInputAudio"].every(k => typeof client[k] === "function");
    }));
  }
  assert.deepEqual(errors, []);
});
