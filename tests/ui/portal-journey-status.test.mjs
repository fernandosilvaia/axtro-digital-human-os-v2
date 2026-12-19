import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const portal = createRequire(new URL("../../apps/portal/package.json", import.meta.url));
const { renderToStaticMarkup: render } = portal("react-dom/server");
const app = "app/(app)";
const preview = app + "/agentes/[id]/testar";

// Run the actual pages and action with no network, mail, checkout, or host environment.
function load(fileName, stubs = {}, env = {}) {
  const source = readFileSync(new URL("../../apps/portal/src/" + fileName, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports, process: { env },
    require(name) {
      if (Object.hasOwn(stubs, name)) return stubs[name];
      if (["react", "react/jsx-runtime", "react-dom"].includes(name)) return portal(name);
      assert.fail("Unexpected dependency " + name);
    },
  });
  return exports;
}

const empty = () => null;
const shared = {
  "@/lib/site": { SITE_NAME: "QA" },
  "@/components/status-badge": { StatusBadge: empty },
};
// O catálogo lê a chave do checkout direto deste objeto, que os testes alteram.
const billingEnv = {};
const plans = load("lib/billing/plans.ts", {}, billingEnv);
const activeAgent = { name: "QA", id: "one", status: "active" };
const admin = { provisioned: true, tenant: { id: "tenant-a" }, role: "tenant_admin" };

async function dashboard(agents, sources, overrides = {}) {
  const { default: Page } = load(app + "/dashboard/page.tsx", {
    ...shared, "next/link": { default: "a" },
    "@/lib/format-date": { formatLongDate: empty, formatDateTime: empty },
    "@/lib/portal-data": {
      fetchTenantOverview: async () => ({ ...admin, counts: { agents: 9, contacts: 9, knowledge_sources: 8, sessions: 7 } }),
      fetchConversationTranscripts: async () => [], fetchUsageSummary: async () => null,
      fetchAgents: async () => agents, fetchKnowledgeSources: async () => sources, ...overrides,
    },
  });
  return render(await Page());
}

test("dashboard distinguishes registered, active, and unverified resources before linking to a test", async () => {
  const initial = await dashboard([], []);
  assert.match(initial, /href="\/agentes#novo-agente">Criar agente/);
  const operator = await dashboard([], [], { fetchTenantOverview: async () => ({ ...admin, role: "tenant_operator" }) });
  assert.match(operator, /Peça a um administrador/);
  assert.doesNotMatch(operator, /#novo-agente/);
  const draft = { id: "draft", status: "draft" };
  const first = await dashboard([draft], [{ status: "revoked" }]);
  assert.match(first, /aria-valuenow="0"/);
  assert.match(first, /Ative o primeiro agente/);
  assert.doesNotMatch(first, /Fontes autorizadas|Contatos prontos/);
  const waiting = await dashboard([activeAgent], [{ status: "pending" }, { status: "stale" }]);
  assert.match(waiting, /aria-valuenow="33"/);
  assert.match(waiting, /href="\/conhecimento">Ver fontes/);
  const ready = await dashboard([draft, activeAgent], [{ status: "active" }]);
  assert.match(ready, /aria-valuenow="67"/);
  assert.match(ready, /href="\/agentes\/one\/testar">Testar agente/);
  const unknown = await dashboard([], [], { fetchAgents: async () => { throw new Error("offline"); } });
  assert.match(unknown, /href="\/dashboard">Atualizar dados/);
  assert.doesNotMatch(unknown, /Ative o primeiro agente/);
});

const { BillingSection } = load(app + "/configuracoes/billing-section.tsx", {
  "@/lib/billing/plans": plans,
  "@/lib/actions/billing": { openBillingPortal: empty, startCheckout: empty },
  "./submit-once-button": load(app + "/configuracoes/submit-once-button.tsx"),
});
function billingHtml(billing, props = {}) {
  return render(BillingSection({ billing, isAdmin: true, billingSuccess: false, billingError: null, ...props }));
}

test("checkout return alone never confirms a subscription or offers a second checkout", () => {
  const noPlan = { plan_id: null, status: null };
  for (const props of [{ billingSuccess: true }, { billingError: "checkout_pendente" }, { billingError: "checkout_conflito" }]) {
    const html = billingHtml(noPlan, props);
    assert.match(html, /Ainda não há confirmação/);
    assert.doesNotMatch(html, />Assinar<|assinatura ativa|Assinatura confirmada/i);
  }
  assert.match(billingHtml(noPlan, { billingError: "__proto__" }), /Não foi possível concluir/);
  assert.doesNotMatch(billingHtml(noPlan, { billingError: "ja_assinante" }), /assinatura ativa/);
  assert.match(billingHtml(noPlan), /Conversas em vídeo exigem um plano ativo/);
  // D-V2-252: sem a chave explícita, a conta sem plano vê a contratação por proposta, nunca o catálogo em dólar.
  try {
    for (const closed of [undefined, "", "OPEN", "1"]) {
      if (closed === undefined) delete billingEnv.BILLING_SELF_SERVE_CHECKOUT;
      else billingEnv.BILLING_SELF_SERVE_CHECKOUT = closed;
      for (const billing of [noPlan, { status: "canceled" }]) {
        const html = billingHtml(billing);
        assert.match(html, /contratados com a equipe, por proposta, na tabela do seu país/);
        assert.match(html, /href="\/precos"[^>]*>Ver planos e pedir proposta</);
        assert.doesNotMatch(html, />Assinar<|US\$|conversas incluídas/);
      }
    }
    assert.match(billingHtml(noPlan, { billingError: "contratacao_assistida" }), /role="alert"[^>]*>Os planos são contratados com a equipe/);
    billingEnv.BILLING_SELF_SERVE_CHECKOUT = "open";
    assert.match(billingHtml({ status: "canceled" }), />Assinar</);
    assert.doesNotMatch(billingHtml(noPlan, { isAdmin: false }), />Assinar</);
  } finally {
    delete billingEnv.BILLING_SELF_SERVE_CHECKOUT;
  }
  assert.doesNotMatch(billingHtml(null, { billingSuccess: true }), />Assinar<|Assinatura confirmada/);
});

test("billing distinguishes current, stale, and delinquent plans without deriving invoices from usage", () => {
  const current = {
    plan_id: "piloto", status: "active", stripe_customer_id: "customer",
    current_period_start: "2000-01-01", current_period_end: "2100-01-01", conversations_this_period: 9321,
  };
  assert.match(billingHtml(current), /Ativa/);
  assert.doesNotMatch(billingHtml(current), /9321|9.321|>Assinar</);
  assert.match(billingHtml({ ...current, current_period_end: "2001-01-01" }), /Período a verificar/);
  const overdue = { ...current, status: "past_due" };
  assert.match(billingHtml(overdue, { billingSuccess: true }), /Pagamento pendente/);
  assert.match(billingHtml(overdue), />Gerenciar assinatura</);
  assert.doesNotMatch(billingHtml(overdue, { isAdmin: false }), />Gerenciar assinatura<|>Assinar</);
  assert.doesNotMatch(billingHtml(overdue), /O plano inclui|>Assinar</);
});

async function previewHtml(role, fake, key) {
  const { default: Page } = load(preview + "/page.tsx", {
    ...shared,
    "next/navigation": { notFound: assert.fail },
    "@/lib/portal-data": { fetchAgents: async () => [activeAgent], fetchTenantOverview: async () => ({ ...admin, role }) },
    "@/lib/actions/agent-brain": { fetchAgentBrainStatus: empty },
    "@/lib/actions/agent-video-config": { fetchAgentVideoConfigStatus: async () => ({}) },
    "@/lib/knowledge": { fakeProvidersEnabled: () => fake },
    "@/lib/public-origin": { portalPublicOrigin: () => "https://example.test" },
    "./closing-proposal": load(preview + "/closing-proposal.tsx", {
      "@/lib/actions/proposal": { sendClosingProposal: empty }, "@/lib/billing/plans": plans,
    }),
    "./preview-chat": load(preview + "/preview-chat.tsx"),
    "./custom-brain": { CustomBrain: empty }, "./meeting-sessions": { MeetingSessions: empty },
    "@/lib/closers/mary-pilot": { maryPilot: () => null },
    "@/lib/closers/mary-policy": { maryConfig: () => null }, "./mary-invite": { MaryInvite: empty },
    "./life-rehearsal": { LifeRehearsal: empty },
    "./presentation-room": { PresentationRoom: empty }, "./video-config": { VideoConfig: empty },
    "./external-meeting": { ExternalMeeting: empty }, "./video-call": { VideoCall: empty },
  }, { TAVUS_API_KEY: key });
  return render(await Page({ params: Promise.resolve({ id: activeAgent.id }) }));
}

test("preview warns of real video even with simulated deck and limits proposal rehearsal to fake admins", async () => {
  const mixed = await previewHtml(admin.role, true, "synthetic-only");
  assert.match(mixed, /serviço real e pode gerar custos/);
  assert.match(mixed, /apresentação é simulada/);
  assert.match(mixed, /reuniões externas está indisponível/);
  assert.match(mixed, /Confira acima/);
  assert.match(mixed, /Simular proposta/);
  assert.doesNotMatch(mixed, /Enviar proposta|synthetic-only/);
  const operator = await previewHtml("tenant_operator", true);
  assert.match(operator, /vídeo está indisponível/);
  assert.doesNotMatch(operator, /proposal-email|Simular proposta/);
  const live = await previewHtml(admin.role, false, "synthetic-only");
  assert.match(live, /apresentação também pode abrir uma chamada real/);
  assert.doesNotMatch(live, /proposal-email|Simular proposta/);
});

test("proposal action refuses live, operator, and other-account requests and simulates without PII or egress", async () => {
  const events = [];
  let overview = admin;
  let fake = false;
  const { sendClosingProposal } = load("lib/actions/proposal.ts", {
    "@/lib/knowledge": { fakeProvidersEnabled: () => fake },
    "@/lib/billing/plans": plans,
    "@/lib/portal-data": { fetchTenantOverview: async () => overview, fetchAgents: async () => [activeAgent] },
    "@/lib/rate-limit": { isRateLimited: () => false },
    "@/lib/supabase/server": { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "user" } } }) } }) },
    "@/lib/telemetry": { logEvent: (...args) => events.push(args) },
  });
  const form = new FormData();
  form.set("agent_id", activeAgent.id);
  form.set("prospect_company", "Fictitious");
  form.set("prospect_email", "demo@example.test");
  form.set("plan_id", "piloto");
  const submit = () => sendClosingProposal({ done: false, error: null }, form);
  assert.equal((await submit()).done, false);
  fake = true;
  overview = { ...admin, role: "tenant_operator" };
  assert.equal((await submit()).done, false);
  overview = admin;
  form.set("agent_id", "other-tenant-agent");
  assert.equal((await submit()).done, false);
  form.set("agent_id", activeAgent.id);
  assert.equal((await submit()).done, true);
  assert.deepEqual(events.map(([name]) => name), ["closing_proposal_checkout_blocked", "closing_proposal_simulated"]);
  assert.doesNotMatch(JSON.stringify(events), /Fictitious|demo@example/);
});
