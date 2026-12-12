import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../../apps/portal/src/app/(app)/agentes/[id]/testar/mary-invite.tsx", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  fileName: "mary-invite.tsx",
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
}).outputText;
const id = "019f0000-0000-7000-8000-000000000002";
const url = "https://example.invalid/atendimento/mary#" + "b".repeat(64);
const submit = {preventDefault() {}};
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const fixedNow = new Date(2026, 0, 10, 10, 0).getTime();

// Replay the real JSX with no storage, navigation, server or browser clipboard.
function harness({crmStart, ready = true, issue = async () => ({id, url}), revoke = async () => true, blocked = false} = {}) {
  let i, mounted = false;
  const hooks = [], issues = [], revocations = [], copies = [];
  const react = {
    useState(value) {
      const slot = i++;
      if (!(slot in hooks)) hooks[slot] = value;
      return [hooks[slot], next => { hooks[slot] = next; }];
    },
    useRef(value) { return hooks[i++] ??= {current: value}; },
    useEffect(effect) { if (!mounted) effect(); },
  };
  const jsx = (type, props) => typeof type === "function" ? type(props) : {type, props};
  const context = vm.createContext({
    Date: class extends Date { static now() { return fixedNow; } },
    navigator: {clipboard: {async writeText(value) { if (blocked) throw new Error("Permission denied"); copies.push(value); }}},
  });
  const module = {exports: {}};
  const require = name => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return {jsx, jsxs: jsx, Fragment: "fragment"};
    if (name === "./mary-invite.module.css") return {default: {}};
    if (name === "@/lib/actions/mary-video") return {
      issueMaryInvite(...args) { issues.push(args); return issue(...args); },
      revokeMaryInvite(key) { revocations.push(key); return revoke(key); },
    };
    throw new Error(name);
  };
  new vm.Script(`(function(exports,require){${code}\n})`).runInContext(context)(module.exports, require);
  function render() {
    i = 0;
    const tree = module.exports.MaryInvite({agentId: "mary", ready, crmStart});
    mounted = true;
    assert.ok(!JSON.stringify(tree).includes(url), "private URL must stay out of markup");
    const all = node => Array.isArray(node) ? node.flatMap(all) : node?.props ? [node, ...all(node.props.children)] : [node];
    return all(tree);
  }
  render();
  const controls = type => render().filter(node => node?.type === type).map(node => node.props);
  const change = (value, index = 0) => controls("input")[index].onChange({currentTarget: {value}});
  const button = label => controls("button").find(control => control.children === label);
  return {controls, change, button, issues, revocations, copies, text: () => render().filter(node => typeof node === "string").join(" ")};
}

test("Mary invite uses local time, suppresses double clicks and copies only on request", async () => {
  let resolve;
  const h = harness({issue: () => new Promise(done => { resolve = done; })});
  h.change("2026-01-11T09:15");
  const issue = h.controls("form")[0].onSubmit;
  issue(submit); issue(submit);
  assert.deepEqual(h.issues, [["mary", new Date(2026, 0, 11, 9, 15).toISOString()]]);
  assert.ok(h.button("Gerar convite").disabled);
  resolve({id, url}); await settle();
  assert.match(h.text(), /Entrada permitida/);
  assert.ok(h.text().includes(id));
  assert.deepEqual(h.copies, []);
  const copy = h.button("Copiar link").onClick;
  copy(); copy(); await settle();
  assert.deepEqual(h.copies, [url]);
  const revoke = h.button("Revogar convite").onClick;
  revoke(); revoke(); await settle();
  assert.deepEqual(h.revocations, [id]);
  assert.equal(h.button("Copiar link"), undefined);
  assert.match(h.text(), /Convite revogado/);
});

test("Mary invite rejects invalid days, past and distant dates before issue", async () => {
  const h = harness();
  for (const value of ["2026-02-30T09:00", "2026-01-10T09:59", "2026-02-10T11:00", ""]) {
    h.change(value);
    h.controls("form")[0].onSubmit(submit); await settle();
    assert.match(h.text(), /horário válido/);
  }
  assert.deepEqual(h.issues, []);
});

test("Mary disabled allows revocation by ID after reload without sending arbitrary text", async () => {
  const h = harness({ready: false});
  assert.equal(h.button("Gerar convite"), undefined);
  h.change("invalid");
  h.controls("form")[0].onSubmit(submit); await settle();
  assert.deepEqual(h.revocations, []);
  h.change(id);
  h.controls("form")[0].onSubmit(submit); await settle();
  assert.deepEqual(h.revocations, [id]);
  assert.match(h.text(), /Convite revogado/);
});

test("Mary clipboard and revocation errors never claim completion, hiding keeps the invitation valid", async () => {
  const h = harness({blocked: true, revoke: async () => false});
  h.change("2026-01-11T09:15");
  h.controls("form")[0].onSubmit(submit); await settle();
  h.button("Copiar link").onClick(); await settle();
  assert.match(h.text(), /Cópia bloqueada/);
  h.button("Revogar convite").onClick(); await settle();
  assert.match(h.text(), /Revogação não confirmada/);
  h.button("Ocultar link").onClick();
  assert.match(h.text(), /continua válido/);
  assert.equal(h.button("Copiar link"), undefined);
  assert.deepEqual(h.copies, []);
  assert.deepEqual(h.revocations, [id]);
});

test("Calendar handoff preserves the exact instant, requires admin action and cannot issue when disabled", async () => {
  const crmStart = "2026-01-11T22:17:00.000Z";
  const h = harness({crmStart});
  assert.equal(h.controls("input").some(c => c.type === "datetime-local"), false);
  assert.match(h.text(), /Horário da Agenda/);
  assert.equal(h.issues.length, 0);
  h.controls("form")[0].onSubmit(submit);
  await settle();
  assert.deepEqual(h.issues, [["mary", crmStart]]);
  assert.equal(harness({crmStart, ready:false}).button("Gerar convite"), undefined);
  const expired = harness({crmStart:"2025-06-01T00:00:00.000Z"});
  expired.controls("form")[0].onSubmit(submit);
  assert.equal(expired.issues.length, 0);
});
