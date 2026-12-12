import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {sha256Canonical} from "../../packages/domain/dist/index.js";
import {MARY_DISCLOSURE as notice} from "../../apps/portal/src/lib/closers/mary-policy.ts";
import * as presentation from "../../apps/portal/src/lib/presentation/billion-life.ts";
import { maryTurn } from "../../apps/portal/src/lib/presentation/mary-guide.ts";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const access = JSON.parse(read("contracts/examples/valid/private_video_access.json"));
const invite = "1".repeat(64), stopKey = "07".repeat(32), noticeHash = sha256Canonical(notice);
const purposes = ["disclosure", "essentialProcessing", "recording", "transcription", "behavioralAnalysis", "visualAnalysis"];
const code = ts.transpileModule(read("apps/portal/src/app/atendimento/mary/guest-room.tsx")
  .replace('import("@daily-co/daily-js")', "loadDaily()"), {
    fileName: "guest-room.tsx", compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
  }).outputText;
const pending = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return {resolve, promise}; };
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
const fail = async () => { throw new Error("Synthetic failure"); };

// Execute the client component with controlled effects, media frame, history,
// timers and server actions. No real camera, clipboard, network or persistence.
function harness(options = {}) {
  const hooks = [], timers = new Map(), listeners = new Map(), daily = new Map();
  const state = {requests: [], claims: [], stops: [], joins: [], urls: [], imports: 0, frames: 0, destroys: 0, timers, listeners};
  const pathname = "/atendimento/mary";
  const location = {pathname, hash: options.hash ?? "#" + invite};
  const window = {
    location,
    history: {replaceState(_state, _title, url) { state.urls.push(url); location.hash = ""; }},
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name, listener) { if (listeners.get(name) === listener) listeners.delete(name); },
    setTimeout(callback, ms) { timers.set(ms, callback); return ms; },
    clearTimeout(id) { timers.delete(id); },
  };
  const room = {
    on(name, callback) { daily.set(name, callback); return room; },
    async join(args) { state.joins.push({...args}); return options.join?.(); },
    async destroy() { state.destroys++; return options.destroy?.(); },
  };
  const context = vm.createContext({
    window, crypto: {getRandomValues: bytes => bytes.fill(7)},
    async loadDaily() {
      state.imports++;
      await options.load?.();
      return {default: {createFrame(node) {
        state.frames++;
        if (!node) throw new Error("missing frame");
        return room;
      }}};
    },
  });
  let position, cleanup, mounted = true;
  const effects = [];
  const react = {
    useState(initial) {
      const i = position++;
      if (!(i in hooks)) hooks[i] = initial;
      return [hooks[i], value => { hooks[i] = value; }];
    },
    useRef(initial) { return hooks[position++] ??= {current: initial}; },
    useCallback(handler) { return hooks[position++] ??= handler; },
    useEffect(effect) { if (!hooks[position++]) { hooks[position - 1] = true; effects.push(effect); } },
  };
  const jsx = (type, props) => typeof type === "function" ? type(props) : {type, props};
  const require = name => {
    if (name === "@/lib/presentation/billion-life") return presentation;
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return {jsx, jsxs: jsx, Fragment: "fragment"};
    if (name === "@/components/mary/room.module.css") return {default: {}};
    if (name === "@/components/mary/room-shell") return {MaryRoom: props => [props.action, props.children]};
    if (name === "@/lib/actions/mary-video") return {
      async requestMaryReview(key, confirmed) { state.requests.push([key,confirmed]); return options.review?.(); },
      async joinMaryVideo(token, key, consent, hash) {
        state.claims.push([token, key, {...consent}, hash]);
        return options.claim ? options.claim() : access;
      },
      async stopMaryVideo(key) { state.stops.push(key); return options.stop ? options.stop() : true; },
    };
    throw new Error(name);
  };
  const module = {exports: {}};
  new vm.Script(`(function(exports,require){${code}\n})`).runInContext(context)(module.exports, require);
  const all = node => Array.isArray(node) ? node.flatMap(all) : node?.props ? [node, ...all(node.props.children)] : [node];
  function render() {
    if (!mounted) return [];
    position = 0;
    const tree = module.exports.GuestRoom({enabled: options.enabled ?? true, notice, noticeHash});
    const markup = JSON.stringify(tree);
    for (const secret of [invite, stopKey, access.meetingToken]) assert.ok(!markup.includes(secret), "secret in rendered UI");
    const nodes = all(tree);
    for (const node of nodes) if (node?.props?.ref) node.props.ref.current = {};
    for (const effect of effects.splice(0)) cleanup = effect();
    return nodes;
  }
  state.text = () => render().filter(node => typeof node === "string").join(" ");
  state.button = name => render().find(node => node?.type === "button" && node.props.children === name)?.props;
  state.inputs = () => render().filter(node => node?.type === "input");
  state.check = (i, checked = true) => state.inputs()[i].props.onChange({target: {checked}});
  state.click = name => { const button = state.button(name); assert.ok(button && !button.disabled); button.onClick(); render(); };
  state.enter = async () => { purposes.forEach((_, i) => state.check(i)); state.click("Entrar na videochamada"); await flush(); };
  state.emit = (name, event) => (daily.get(name) ?? listeners.get(name))?.(event);
  state.select = value => render().find(node => node?.type === "select").props.onChange({ target: { value } });
  state.title = () => render().find(node => node?.type === "h2")?.props.children;
  state.unmount = () => { mounted = false; cleanup(); };
  render();
  assert.deepEqual(state.urls, options.hash === "" ? [] : [pathname]);
  assert.equal(location.hash, "");
  return state;
}

test("Mary requires all six distinct purposes, sends the displayed hash once, keeps credentials outside URLs", async () => {
  const h = harness();
  assert.ok(h.text().includes(notice.title));
  assert.equal(h.inputs().length, 6);
  for (const [i, name] of purposes.entries()) {
    assert.ok(h.text().includes(notice.purposes[name]));
    assert.equal(h.inputs()[i].props.checked, false);
    const button = h.button("Entrar na videochamada");
    assert.ok(button.disabled);
    button.onClick();
    h.check(i);
  }
  h.check(1, false);
  assert.ok(h.button("Entrar na videochamada").disabled);
  assert.equal(h.claims.length, 0);
  h.check(1);
  const enter = h.button("Entrar na videochamada").onClick;
  enter(); enter(); h.text(); await flush();
  assert.deepEqual(h.claims, [[invite, stopKey, Object.fromEntries(purposes.map(p => [p, true])), noticeHash]]);
  assert.deepEqual(h.joins, [{url: access.url, token: access.meetingToken, userName: "Participante"}]);
  assert.equal(h.timers.size, 0); assert.match(h.text(), /Sala de atendimento/);
  h.unmount(); await flush();
  assert.equal(h.listeners.size, 0); assert.equal(h.destroys, 1); assert.deepEqual(h.stops, [stopKey]);
});

test("Mary refuses incomplete or disabled invitations and a participant can decline without effects", async () => {
  for (const options of [{hash: ""}, {hash: "#invalid"}, {hash: "#" + invite + "?extra"}, {enabled: false}, {}]) {
    const h = harness(options);
    if (Object.keys(options).length === 0) {
      h.check(0); h.click("Prefiro sair");
      assert.match(h.text(), /Nenhuma chamada foi iniciada/);
    }
    assert.equal(h.button("Entrar na videochamada"), undefined);
    h.unmount(); await flush();
    assert.deepEqual([h.claims.length, h.imports, h.stops.length], [0, 0, 0]);
  }
});

test("Mary cancels a pending claim, retries stop on late binding and never attaches the room", async () => {
  const claim = pending();
  let attempts = 0;
  const h = harness({claim: () => claim.promise, stop: () => ++attempts > 1});
  await h.enter(); h.click("Encerrar chamada"); await flush();
  assert.deepEqual(h.stops, [stopKey]);
  claim.resolve(access); await flush();
  assert.deepEqual(h.stops, [stopKey, stopKey]); assert.equal(h.imports, 0);
  assert.equal(h.frames, 0); assert.equal(h.timers.size, 0);
  assert.match(h.text(), /aceitou o pedido/);
});

for (const confirmed of [true, false]) test(`Mary serializes late admission behind pending stop, first accepted=${confirmed}`, async () => {
  const claim = pending(), firstStop = pending();
  let attempts = 0;
  const h = harness({claim: () => claim.promise, stop: () => ++attempts === 1 ? firstStop.promise : true});
  await h.enter(); h.click("Encerrar chamada");
  claim.resolve(access); await flush();
  assert.deepEqual(h.stops, [stopKey]);
  assert.match(h.text(), /Aguardando confirmação/);
  firstStop.resolve(confirmed); await flush();
  assert.deepEqual(h.stops, confirmed ? [stopKey] : [stopKey, stopKey]);
  assert.match(h.text(), /aceitou o pedido/);
  assert.equal(h.imports, 0); assert.equal(h.joins.length, 0);
  h.unmount(); await flush();
  assert.equal(attempts, confirmed ? 1 : 2);
});

test("Mary rechecks a late claim after unmount and never opens its frame", async () => {
  const claim = pending();
  let attempts = 0;
  const h = harness({claim: () => claim.promise, stop: () => ++attempts > 1});
  await h.enter(); h.unmount(); await flush();
  assert.equal(h.listeners.size, 0); assert.equal(h.timers.size, 0);
  claim.resolve(access); await flush();
  assert.deepEqual(h.stops, [stopKey, stopKey]); assert.equal(h.imports, 0);
});

for (const stage of ["load", "join"]) test(`Mary cancellation during ${stage} discards a delayed continuation`, async () => {
  const operation = pending();
  const h = harness({[stage]: () => operation.promise});
  await h.enter();
  assert.match(h.text(), /Preparando sua videochamada/);
  h.click("Encerrar chamada");
  operation.resolve(); await flush();
  assert.equal(h.frames, stage === "load" ? 0 : 1); assert.equal(h.destroys, h.frames);
  assert.deepEqual(h.stops, [stopKey]); assert.match(h.text(), /aceitou o pedido/);
  assert.equal(h.timers.size, 0);
});

for (const signal of ["left-meeting", "error", "pagehide"]) test(`Mary ${signal} closes once and late events cannot reopen the meeting`, async () => {
  const h = harness({destroy: fail}); await h.enter();
  h.emit(signal); h.emit("left-meeting"); h.emit("error"); await flush();
  assert.match(h.text(), /aceitou o pedido/);
  h.unmount(); await flush();
  assert.deepEqual(h.stops, [stopKey]); assert.equal(h.destroys, 1);
  assert.equal(h.listeners.size, 0);
});

test("a hung remote stop cannot trap a guest in the waiting screen", async () => {
  const stop = pending();
  const h = harness({stop: () => stop.promise});
  await h.enter(); h.click("Encerrar chamada");
  assert.equal(h.destroys, 1);
  h.timers.get(15_000)(); await flush();
  assert.ok(h.button("Tentar encerrar novamente"));
  assert.equal(h.timers.size, 0);
});

test("Mary times out a stalled join and keeps explicit retry after uncertain stop", async () => {
  let retries = 0;
  const join = pending();
  const h = harness({join: () => join.promise, stop: () => ++retries === 1 ? fail() : true});
  await h.enter(); h.timers.get(45_000)(); await flush();
  assert.match(h.text(), /ainda não foi confirmado/);
  join.resolve(); await flush();
  h.click("Tentar encerrar novamente"); await flush();
  assert.deepEqual(h.stops, [stopKey, stopKey]); assert.equal(h.destroys, 1);
  assert.match(h.text(), /aceitou o pedido/);
});

test("Mary denies access without joining, blocks untrusted room data and compensates transport failure", async () => {
  const denied = harness({claim: () => null});
  await denied.enter(); denied.unmount(); await flush();
  assert.deepEqual([denied.imports, denied.stops.length, denied.timers.size], [0, 0, 0]);
  for (const changes of [
    {conversationId: undefined}, {conversationId: "bad/room"}, {conversationId: [access.conversationId]},
    {schema_version: "unknown"}, {url: "https://example.invalid/room"}, {url: access.url + "?t=" + access.meetingToken},
    {url: access.url + access.meetingToken}, {url: access.url + "a".repeat(512)}, {url: [access.url]},
    {meetingToken: ""}, {meetingToken: [access.meetingToken]}, {meetingToken: "a".repeat(8193)},
  ]) {
    const h = harness({claim: () => ({...access, ...changes})});
    await h.enter();
    assert.equal(h.imports, 0); assert.deepEqual(h.stops, [stopKey]);
  }
  for (const stage of ["claim", "load", "join"]) {
    const h = harness({[stage]: fail});
    await h.enter();
    assert.equal(h.frames, stage === "join" ? 1 : 0);
    assert.equal(h.frames, h.destroys); assert.deepEqual(h.stops, [stopKey]);
    assert.equal(h.timers.size, 0);
  }
});

test("Billion video follows the current presenter, keeps manual choice and drops replay or unsolicited text", async () => {
  const h = harness();
  assert.match(h.text(), /Billion Insurance Group/);
  await h.enter();
  const send = (seq, speech, patch = {}, role = "pal") => h.emit("app-message", { data: {
    message_type: "conversation", event_type: "conversation.utterance", conversation_id: access.conversationId,
    turn_idx: 2, seq, properties: { role, speech }, ...patch,
  }});
  assert.equal(h.title(), "O que você quer proteger?");
  send(8, maryTurn("IUL").speech);
  assert.equal(h.title(), "Vida universal indexada (IUL)");
  send(10, "Term Life");
  assert.equal(h.title(), "Term Life");
  for (const patch of [{conversation_id:"other"}, {event_type:"conversation.tool_call"}, {properties:null},
    {message_type:"unknown"}, {turn_idx:1}, {seq:10}, {seq:9}, {seq:NaN}, {seq:undefined}]) send(11, "IUL", patch);
  send(11, "IUL", {}, "replica");
  send(12, "IUL", {}, "user");
  send(11, "IUL");
  send(13, "IUL" + "a".repeat(5000));
  assert.equal(h.title(), "Term Life");
  h.select("life-renewal");
  send(14, "IUL <script>secret</script>");
  assert.equal(h.title(), "Quando o prazo termina");
  h.click("Voltar a acompanhar a Mary");
  assert.equal(h.title(), "Vida universal indexada (IUL)");
  assert.doesNotMatch(h.text(), /script|secret/);
  send(15, "No Term Life e no IUL");
  assert.equal(h.title(), "Compare a mesma necessidade");
  send(16, "O piso do crédito de juros");
  assert.equal(h.title(), "E se os juros forem baixos?");
  send(17, "A ilustração da seguradora");
  assert.equal(h.title(), "Como ler a ilustração");
  send(18, "Entendi. Vamos encerrar por aqui.");
  send(19, "Term Life");
  assert.equal(h.title(), undefined);
  assert.match(h.text(), /para sair da sala/);
  assert.deepEqual(h.stops, []);
  h.click("Encerrar chamada"); await flush();
  send(20, "IUL");
  assert.equal(h.title(), undefined);
  assert.deepEqual(h.stops, [stopKey]);
});

test("review needs explicit confirmation and never invents a receipt", async () => {
  const h = harness({review: () => "protocol-test"});
  await h.enter();
  h.click("Pedir revisão"); h.click("Agora não");
  assert.deepEqual(h.requests, []);
  h.click("Pedir revisão");
  const send = h.button("Confirmar pedido").onClick;
  send(); send(); await flush();
  assert.deepEqual(h.requests, [[h.claims[0][1],true]]);
  assert.match(h.text(), /protocol-test/);
  const denied = harness({review: async () => { throw Error(); }});
  await denied.enter(); denied.click("Pedir revisão"); denied.click("Confirmar pedido"); await flush();
  assert.match(denied.text(), /Não consegui confirmar/);
  assert.doesNotMatch(denied.text(), /Pedido registrado/);
  let resolve;
  const late = harness({review: () => new Promise(done => { resolve = done; })});
  await late.enter(); late.click("Pedir revisão"); late.click("Confirmar pedido");
  late.click("Encerrar chamada"); resolve("late"); await flush();
  assert.doesNotMatch(late.text(), /Pedido registrado/);
});
