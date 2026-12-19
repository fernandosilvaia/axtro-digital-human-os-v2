import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Cópia de portal.spec.ts (2026-09-27) rodando contra o Supabase local
 * isolado deste repo (supabase/config.toml, portas 58420-58429) em vez do
 * .env.local real, que aponta pra produção. Nunca editar .env.local pra
 * isso -- as credenciais da fixture vêm de .env.e2e-local.local
 * (gitignorado, só local). Ver AGENTS.md/CLAUDE.md do projeto pra por que
 * .env.local nunca pode ser usado por testes autenticados.
 */

// A configuração local descobre apenas esta suíte; as configurações padrão
// e pública selecionam seus próprios arquivos. A leitura defensiva permite
// listar esta suíte sem credenciais e informar a fixture local ausente.
let env: Record<string, string> = {};
try {
  const envFile = readFileSync(resolve(import.meta.dirname, "../.env.e2e-local.local"), "utf8");
  env = Object.fromEntries(
    envFile
      .split("\n")
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
} catch {
  // A descoberta de testes continua funcionando. A execução exige fixture.
}

const E2E_TENANT_ADMIN_EMAIL = env.E2E_TENANT_ADMIN_EMAIL ?? "";
const E2E_TENANT_ADMIN_PASSWORD = env.E2E_TENANT_ADMIN_PASSWORD ?? "";
const RAFAELA_ID = "019f6de0-0000-7000-8000-0000000a0001";
const BRUNO_NAME = "Bruno, Closer Empresarial";
// Cookie cache is process-local and never written to disk or logged. Each
// Playwright context remains isolated; only authenticated tests opt in.
let fixtureAuthCookies: Awaited<ReturnType<import("@playwright/test").BrowserContext["cookies"]>> = [];
let fixturePasswordRequests = 0;

function observePasswordRequests(page: import("@playwright/test").Page) {
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/login") fixturePasswordRequests += 1;
  });
}

function authCookiesAreIdentical(
  left: readonly Readonly<{ name: string; value: string; domain: string; path: string }>[],
  right: readonly Readonly<{ name: string; value: string; domain: string; path: string }>[],
): boolean {
  return left.length === right.length && left.every((cookie, index) => {
    const candidate = right[index];
    return candidate !== undefined
      && candidate.name === cookie.name
      && candidate.value === cookie.value
      && candidate.domain === cookie.domain
      && candidate.path === cookie.path;
  });
}

test.beforeAll(() => {
  if (!E2E_TENANT_ADMIN_EMAIL || !E2E_TENANT_ADMIN_PASSWORD) {
    throw new Error("Fixture local incompleta em .env.e2e-local.local. QA não executado.");
  }
});

test.describe.configure({ mode: "serial" });

// Registre apenas contagens de interações. Nunca valores de campos, URLs,
// nomes de controles, cookies ou o HTML autenticado.
let interactions = 0;
let externalRequests = 0;
let pageErrors = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  expect(baseURL).toBe("http://localhost:3101");
  await context.route(/^https?:/, async (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === baseURL || origin === "http://127.0.0.1:58421") return route.continue();
    externalRequests++;
    await route.abort("blockedbyclient");
  });
  page.on("pageerror", () => { pageErrors++; });
  await page.exposeFunction("qaInteraction", () => { interactions++; });
  await page.addInitScript(() => {
    document.addEventListener("click", (event) => {
      if (event.isTrusted && event.target instanceof Element &&
        event.target.closest("a,button,summary,input,select,textarea")) {
        void (window as Window & { qaInteraction?: () => Promise<void> }).qaInteraction?.();
      }
    }, true);
  });
});

test.afterAll(() => {
  console.log("QA local", JSON.stringify({ interactions, externalRequests, pageErrors }));
  expect({ externalRequests, pageErrors }).toEqual({ externalRequests: 0, pageErrors: 0 });
  if (E2E_TENANT_ADMIN_EMAIL && E2E_TENANT_ADMIN_PASSWORD) {
    expect(fixturePasswordRequests, "a suíte deve autenticar por senha uma única vez e reutilizar a sessão real").toBe(1);
  }
});

test("landing pública renderiza e aponta para login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Closer de IA em vídeo para vendas | Axtro Closer AI Human");
  await expect(page.getByRole("heading", { name: "“Achei caro.” E agora?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Explorar a demonstração" })).toBeVisible();
  await expect(page.locator('a[href="/login"]').first()).toBeVisible();
});

test("superfícies públicas de SEO/AEO respondem 200 sem sessão", async ({ request }) => {
  // Achado real 2026-07-24: llms.txt/llms-full.txt ficaram fora da lista de
  // exclusão do middleware de auth e voltavam 307 para /login: quebrava o
  // propósito de AEO (crawlers de IA não autenticam). Só um teste HTTP real
  // pega essa classe de bug; asserção de string no source (portal-seo-surface
  // .test.mjs) não pegou. Cobre todas as rotas públicas do middleware.
  // /rosto-agente é a CÂMERA do bot do Recall.ai nas reuniões externas: o
  // bot navega sem sessão nossa; se o matcher do middleware derrubar essa
  // rota, o agente perde o rosto em TODAS as reuniões Meet/Zoom/Teams em
  // produção. /recuperar-senha idem para usuários sem senha. Mesma classe
  // de bug que já aconteceu duas vezes (llms.txt, api/*).
  for (const path of ["/robots.txt", "/sitemap.xml", "/manifest.json", "/llms.txt", "/llms-full.txt", "/opengraph-image", "/rosto-agente", "/recuperar-senha"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} deveria responder 200 sem redirecionar`).toBe(200);
  }
});

test("rotas /api/* servidor-a-servidor nunca redirecionam para /login", async ({ request }) => {
  // Mesma classe de bug do achado de 2026-07-24 (llms.txt), desta vez em
  // /api/brain e /api/leads/video-session (2026-07-29): cada rota ali tem a
  // própria autenticação por segredo/bearer, nunca sessão de cookie, mas o
  // matcher do middleware só excluía api/health, então as outras caíam no
  // 307 pro /login antes de tocar a lógica da rota. O matcher agora exclui
  // api/* inteiro; este teste prova isso com HTTP real, não com leitura de
  // regex no source.
  const health = await request.get("/api/health", { maxRedirects: 0 });
  expect(health.status(), "/api/health deveria responder 200 sem redirecionar").toBe(200);

  const brain = await request.post("/api/brain/00000000-0000-7000-8000-000000000000/chat/completions", {
    maxRedirects: 0,
    data: { messages: [{ role: "user", content: "oi" }] },
  });
  expect(brain.status(), "/api/brain/.../chat/completions não deveria redirecionar pro login").not.toBe(307);

  const leads = await request.post("/api/leads/video-session", { maxRedirects: 0, data: {} });
  expect(leads.status(), "/api/leads/video-session não deveria redirecionar pro login").not.toBe(307);
});

test("rota protegida sem sessão redireciona para login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("login da fixture de cliente leva à central com progresso e custos explicitamente atribuídos", async ({ page }) => {
  observePasswordRequests(page);
  await page.goto("/login");
  await page.fill('input[type="email"]', E2E_TENANT_ADMIN_EMAIL);
  await page.fill('input[type="password"]', E2E_TENANT_ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Central da sua operação de conversa." })).toBeVisible();
  await expect(page.getByText("Próximo melhor passo", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Prontidão operacional confirmada" })).toHaveAttribute("aria-valuenow", /\d+/);
  // T8: painel de custo (ledger de efeitos pagos, M5-01 renomeou de "estimado" para "atribuído").
  await expect(page.getByText("Custo atribuído hoje")).toBeVisible();
  await expect(page.getByText("Consumo registrado hoje (não é a fatura)")).toBeVisible();
  fixtureAuthCookies = (await page.context().cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
  expect(fixtureAuthCookies.length > 0, "login real deve produzir sessão da fixture").toBe(true);
});

test("a demo permite sair e bloqueia comandos antes de carregar o React", async ({ page }) => {
  await page.goto("/");
  // O streaming de HTML do Next usa scripts inline. Segure só os bundles externos.
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/_next/**", async (route) => {
    if (route.request().resourceType() === "script") await pending;
    await route.fallback();
  });
  try {
    await page.getByRole("button", { name: "Explorar a demonstração" }).click({ noWaitAfter: true });
    await expect(page.getByRole("button", { name: /Agente/i })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Recomeçar percurso" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Sair da demonstração" })).toBeEnabled();
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: /Agente/i })).toBeEnabled();
  await page.getByRole("button", { name: "Sair da demonstração" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("demo isolada preserva cookies, tenant e papel do cliente autenticado", async ({ page, context }) => {
  await login(page);
  await page.goto("/dashboard");

  const role = await page.locator(".user-chip .role").textContent();
  const tenantSlug = await page.locator("dl div", { hasText: "Identificador" }).locator("dd").textContent();
  const authCookiesBefore = (await context.cookies())
    .filter((cookie) => cookie.name.startsWith("sb-"))
    .map(({ name, value, domain, path }) => ({ name, value, domain, path }))
    .sort((left, right) => left.name.localeCompare(right.name));
  expect(authCookiesBefore.length).toBeGreaterThan(0);

  await page.goto("/");
  await page.getByRole("button", { name: "Explorar a demonstração" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/demo/command", async (route) => {
    await pending;
    await route.continue();
  });
  const command = page.waitForRequest((request) =>
    new URL(request.url()).pathname === "/demo/command" && request.method() === "POST",
  );
  const exit = page.getByRole("button", { name: "Sair da demonstração" });
  try {
    await Promise.all([command, page.getByRole("button", { name: /Agente/i }).click()]);
    await expect(exit).toBeDisabled();
  } finally {
    release();
  }
  await exit.click();
  await expect(page).toHaveURL(/\/$/);

  const authCookiesAfter = (await context.cookies())
    .filter((cookie) => cookie.name.startsWith("sb-"))
    .map(({ name, value, domain, path }) => ({ name, value, domain, path }))
    .sort((left, right) => left.name.localeCompare(right.name));
  expect(
    authCookiesAreIdentical(authCookiesBefore, authCookiesAfter),
    "cookies de autenticação devem permanecer idênticos sem imprimir seus valores",
  ).toBe(true);
  expect((await context.cookies()).some((cookie) => cookie.name === "axtro_public_demo")).toBe(false);

  await page.goto("/dashboard");
  const roleAfter = await page.locator(".user-chip .role").textContent();
  const tenantSlugAfter = await page.locator("dl div", { hasText: "Identificador" }).locator("dd").textContent();
  expect(roleAfter === role, "papel autenticado deve permanecer idêntico sem imprimir seu valor").toBe(true);
  expect(tenantSlugAfter === tenantSlug, "tenant deve permanecer idêntico sem imprimir seu identificador").toBe(true);
});

test("navegação móvel fecha com Escape e mantém o foco dentro do menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto("/dashboard");

  const openMenu = page.getByRole("button", { name: "Abrir menu" });
  await expect(openMenu).toBeVisible();
  await openMenu.click();

  // O drawer e o scrim têm o mesmo nome acessível de fechamento; o toggle é
  // o único controle que também expõe aria-expanded.
  const menuToggle = page.locator(".menu-toggle");
  const firstNavigationLink = page.getByRole("link", { name: "Visão geral" });
  const signOutButton = page.getByRole("button", { name: "Sair da conta" });
  await expect(menuToggle).toHaveAttribute("aria-expanded", "true");
  await expect(firstNavigationLink).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await expect(signOutButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(firstNavigationLink).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Abrir menu" })).toBeFocused();
  await expect(page.locator('aside[aria-label="Navegação principal"]')).toHaveAttribute("aria-hidden", "true");
});

test("percurso visual do painel, agentes e atendimento em duas larguras", async ({ page }) => {
  await login(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    for (const [name, url] of [
      ["painel", "/dashboard"], ["agentes", "/agentes"], ["testar", "/agentes/" + RAFAELA_ID + "/testar"],
      ["fontes", "/conhecimento"], ["conversas", "/conversas"], ["ajustes", "/configuracoes"],
    ] as const) {
      await page.goto(url);
      await expect(page.locator("main h1").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
      if (process.env.QA_VISUAL === "1") await page.screenshot({
        path: "/tmp/mary-" + name + "-" + width + ".png", animations: "disabled",
        style: "nextjs-portal, .user-chip, .topbar .subtitle { visibility: hidden !important; }",
      });
    }
  }
});

test("agentes: lista carrega e admin ativa e pausa um rascunho", async ({ page }) => {
  await login(page);
  await page.goto("/agentes");
  const brunoRow = page.locator("tr", { hasText: BRUNO_NAME });
  await expect(brunoRow).toBeVisible();

  // Auto-reparo: se um run anterior falhou ENTRE ativar e pausar, o Bruno
  // ficou ativo no tenant compartilhado e todo run seguinte quebraria aqui
  // pra sempre (auditoria 2026-08-02). Restaura o baseline antes de agir.
  const leftoverPause = brunoRow.getByRole("button", { name: "Pausar" });
  if (await leftoverPause.isVisible().catch(() => false)) {
    await leftoverPause.click();
    await expect(brunoRow.getByRole("button", { name: "Ativar" })).toBeVisible({ timeout: 20_000 });
  }

  // Ativa o rascunho e confirma a mudança de status na própria linha.
  await brunoRow.getByRole("button", { name: "Ativar" }).click();
  await expect(brunoRow.getByRole("button", { name: "Pausar" })).toBeVisible({ timeout: 20_000 });

  // Reverte para não deixar estado sujo no tenant isolado de E2E.
  await brunoRow.getByRole("button", { name: "Pausar" }).click();
  await expect(brunoRow.getByRole("button", { name: "Ativar" })).toBeVisible({ timeout: 20_000 });
});

test("preview textual permanece fechado e vídeo sem provider libera uma nova tentativa", async ({ page }) => {
  await login(page);
  await page.addInitScript(() => {
    const writes: { key: string; value: string }[] = [];
    Object.defineProperty(window, "__e2eCallWrites", { value: writes });
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value);
      if (this === window.sessionStorage && key.startsWith("axtro:call:")) writes.push({ key, value });
    };
  });
  const remoteProviderRequests: string[] = [];
  page.on("request", (request) => {
    const hostname = new URL(request.url()).hostname;
    if (/(?:^|\.)(?:tavus\.(?:io|ai)|daily\.co)$/.test(hostname)) remoteProviderRequests.push(hostname);
  });
  await page.goto(`/agentes/${RAFAELA_ID}/testar`);
  const preview = page.locator('section[aria-labelledby="text-preview-recovery-title"]');
  await expect(preview.getByRole("heading", { name: "Proteção de privacidade em restauração" })).toBeVisible();
  await expect(preview.getByText("nada é enviado a fornecedores", { exact: false })).toBeVisible();
  await expect(preview.locator("form, input, textarea, button")).toHaveCount(0);

  const videoConsent = page.getByRole("group", { name: "Consentimento para esta demonstração" });
  for (const label of [/processamento essencial/, /gravação de áudio/, /transcrição persistente/, /análise comportamental/, /análise visual/]) {
    await videoConsent.getByLabel(label).check();
  }
  const startVideo = page.getByRole("button", { name: "Iniciar conversa em vídeo" });
  await expect(startVideo).toBeEnabled();
  await startVideo.click();
  await expect(page.getByRole("alert").filter({ hasText: "O provider de vídeo ainda não está configurado neste ambiente." })).toBeVisible();
  await expect(startVideo).toBeEnabled();
  const marker = await page.evaluate((agentId) => {
    const writes = ((window as Window & { __e2eCallWrites?: { key: string; value: string }[] }).__e2eCallWrites ?? [])
      .filter(({ key }) => key.endsWith(`:${encodeURIComponent(agentId)}:video`));
    const written = writes[0];
    return {
      writes: writes.length,
      tenantNamespaced: written?.key.split(":").length === 5 && Boolean(written.key.split(":")[2]),
      commandIsUuid: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(written?.value ?? ""),
      cleared: written !== undefined && window.sessionStorage.getItem(written.key) === null,
    };
  }, RAFAELA_ID);
  expect(marker).toEqual({ writes: 1, tenantNamespaced: true, commandIsUuid: true, cleared: true });
  expect(remoteProviderRequests).toEqual([]);
});

test("apresentação simulada abre o deck e navega slides", async ({ page }) => {
  await login(page);
  await page.goto(`/agentes/${RAFAELA_ID}/testar`);
  // Bridge de runtime (M5-02) exige as 5 confirmações de consentimento antes
  // de habilitar "Iniciar apresentação": sem isto o botão fica desabilitado
  // pra sempre e o teste estoura o timeout. Escopado ao fieldset da
  // apresentação: a página também renderiza consentimento pro vídeo/reunião
  // externa com texto parecido, e um getByLabel solto bate nos dois.
  const presentationConsent = page.getByRole("group", { name: "Consentimento para esta apresentação" });
  const start = page.getByRole("button", { name: "Iniciar apresentação" });
  await expect(start).toBeDisabled();
  await presentationConsent.getByLabel(/processamento essencial/).check();
  await presentationConsent.getByLabel(/gravação de áudio/).check();
  await presentationConsent.getByLabel(/transcrição persistente/).check();
  await presentationConsent.getByLabel(/análise comportamental/).check();
  await expect(start).toBeDisabled();
  await presentationConsent.getByLabel(/análise visual/).check();
  await page.getByRole("button", { name: "Iniciar apresentação" }).click();
  await expect(page.getByText("Modo demonstração: sem fornecedor de vídeo")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("1/7")).toBeVisible();
  await page.getByRole("button", { name: "Próximo →" }).click();
  await expect(page.getByText("2/7")).toBeVisible();
  await expect(page.getByText("Nossa agenda")).toBeVisible();
  await page.getByRole("button", { name: "← Anterior" }).click();
  await expect(page.getByText("1/7")).toBeVisible();
  await expect(page.getByRole("button", { name: "← Anterior" })).toBeDisabled();
  const next = page.getByRole("button", { name: "Próximo →" });
  for (let slide = 2; slide <= 7; slide++) {
    await next.click();
    await expect(page.getByText(`· ${slide}/7`)).toBeVisible();
  }
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Encerrar", exact: true }).click();
  await page.getByRole("button", { name: "Nova apresentação" }).click();
  await expect(start).toBeDisabled();
  await expect(presentationConsent.getByRole("checkbox", { checked: true })).toHaveCount(0);
});

test("signup renderiza o formulário de criação de conta", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();
  await expect(page.locator('button[type="submit"]')).toBeVisible();
});

test("configurações: seção de plano visível e ciclo completo de convite (criar → revogar)", async ({ page }) => {
  await login(page);
  await page.goto("/configuracoes");
  // D-V2-101 trocou a seção estática "Plano e contratação" pela cobrança
  // real ("Plano e cobrança", com card de plano OU aviso de indisponível:
  // os dois estados válidos do BillingSection desacoplado).
  await expect(page.getByText("Plano e cobrança")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver todos os planos" })).toBeVisible();

  // Convite com e-mail único por execução; revogado ao final pra não deixar
  // estado sujo no tenant isolado de E2E (o envio de e-mail é mock no fake mode).
  const inviteEmail = `e2e-${Date.now().toString(36)}@example.com`;
  await page.fill("#invite-email", inviteEmail);
  await page.getByRole("button", { name: "Convidar" }).click();
  await expect(page.getByText("Convite registrado", { exact: false })).toBeVisible({ timeout: 20_000 });

  const inviteRow = page.locator("tr", { hasText: inviteEmail });
  await expect(inviteRow).toBeVisible();
  await inviteRow.getByRole("button", { name: "Revogar" }).click();
  await expect(inviteRow).not.toBeVisible({ timeout: 20_000 });
});

test("conhecimento: revogar e reativar uma fonte restaura o estado", async ({ page }) => {
  await login(page);
  await page.goto("/conhecimento");
  // Precisa ser uma fonte COM conteúdo ingerido: reativar exige versões
  // (achado real: a fonte seed "FAQ" nunca teve ingestão e não reativa).
  const sourceName = "Método Silva, Biblioteca de Objeções e Respostas (Kit 05)";
  await expect(page.getByText(sourceName)).toBeVisible();

  // Auto-reparo: run anterior pode ter morrido com a fonte revogada, reativa
  // antes, senão o botão "Revogar" não existe e o teste quebra pra sempre.
  const leftoverReactivate = page.getByRole("button", { name: `Reativar a fonte ${sourceName}` });
  if (await leftoverReactivate.isVisible().catch(() => false)) {
    await leftoverReactivate.click();
    await expect(page.getByRole("button", { name: `Revogar a fonte ${sourceName}` })).toBeVisible({ timeout: 20_000 });
  }

  await page.getByRole("button", { name: `Revogar a fonte ${sourceName}` }).click();
  await expect(page.getByRole("button", { name: `Reativar a fonte ${sourceName}` })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: `Atualizar o conteúdo da fonte ${sourceName}` })).toHaveCount(0);

  await page.getByRole("button", { name: `Reativar a fonte ${sourceName}` }).click();
  await expect(page.getByRole("button", { name: `Revogar a fonte ${sourceName}` })).toBeVisible({ timeout: 20_000 });
});

test("termos e privacidade são públicos e linkados no signup", async ({ page, request }) => {
  for (const path of ["/termos", "/privacidade"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} deveria ser público`).toBe(200);
  }
  await page.goto("/signup");
  await expect(page.locator('a[href="/termos"]')).toBeVisible();
  await expect(page.locator('a[href="/privacidade"]')).toBeVisible();
});

// A auditoria WCAG 2.1 A/AA de public-discovery.spec.ts só cobre a
// superfície pública: nunca existiu um jeito de logar de verdade pra testar
// o app-shell autenticado (o motivo desta suíte local inteira existir) até
// esta suíte rodar pela primeira vez. Mesma varredura, agora nas 5 páginas
// do menu principal. A suíte é serial e preserva os registros de ciclo
// de vida: a exclusão individual está indisponível.
//
// Um único teste faz um único login e varre as 5 páginas na mesma sessão,
// em vez de 5 testes chamando login() cada um: um login por página nesta
// suíte (que já loga bastante em outros testes) estourou de verdade o
// limitador de 10 tentativas/min por IP de signIn() (achado rodando pela
// primeira vez, "Muitas tentativas em sequência" na tela) -- rate limit
// correto do produto, não bug, só um jeito errado de escrever o teste.
const AUTHENTICATED_ACCESSIBILITY_SCANNED_PATHS = ["/dashboard", "/agentes", "/conhecimento", "/conversas", "/configuracoes"] as const;

test("app-shell autenticado não tem violação de acessibilidade WCAG 2.1 A/AA detectável automaticamente", async ({ page }) => {
  await login(page);
  const allViolations: Record<string, unknown> = {};
  for (const path of AUTHENTICATED_ACCESSIBILITY_SCANNED_PATHS) {
    await page.goto(path, { waitUntil: "networkidle" });
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    if (results.violations.length > 0) {
      allViolations[path] = results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => node.target.join(" ")),
      }));
    }
  }
  expect(allViolations, `violações de acessibilidade: ${JSON.stringify(allViolations, null, 2)}`).toEqual({});
});

test("ciclo de vida do agente: criar, ativar, pausar e preservar sem exclusão", async ({ page }) => {
  await login(page);
  await page.goto("/agentes");

  // Fixture isolada preservada: exclusão individual não está disponível.
  const agentName = `E2E Ciclo ${Date.now().toString(36)}`;
  await page.fill("#agent-name", agentName);
  await page.getByRole("button", { name: "Criar rascunho" }).click();
  const row = page.locator("tr", { hasText: agentName });
  // 30s: no CI o e2e roda contra o build de produção num runner lento,
  // action + revalidação + RSC levam mais que no dev server local.
  await expect(row).toBeVisible({ timeout: 30_000 });

  await row.getByRole("button", { name: "Ativar" }).click();
  await expect(row.getByRole("button", { name: "Pausar" })).toBeVisible({ timeout: 20_000 });

  await row.getByRole("button", { name: "Pausar" }).click();
  await expect(row.getByRole("button", { name: "Ativar" })).toBeVisible({ timeout: 20_000 });

  await expect(row.getByRole("button", { name: /Excluir|Confirmar exclusão/i })).toHaveCount(0);
  await expect(page.getByText("A exclusão individual de agentes está indisponível.", { exact: false })).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Ativar" })).toBeVisible();
  await expect(row.getByRole("button", { name: /Excluir|Confirmar exclusão/i })).toHaveCount(0);
});

test("ciclo de vida da fonte: preservar pendente e manter revogação reversível", async ({ page }) => {
  await login(page);
  await page.goto("/conhecimento");

  const sourceName = `E2E Fonte ${Date.now().toString(36)}`;
  await page.fill("#source-name", sourceName);
  await page.getByRole("button", { name: /Cadastrar/ }).click();
  const row = page.locator("tr", { hasText: sourceName });
  await expect(row).toBeVisible({ timeout: 30_000 });

  await expect(row.getByText("Pendente", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: /Excluir|Confirmar exclusão|Revogar|Reativar/i })).toHaveCount(0);
  await expect(page.getByText("A exclusão individual de fontes está indisponível.", { exact: false })).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(row.getByText("Pendente", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Excluir|Confirmar exclusão/i })).toHaveCount(0);

  // A fonte ingerida da fixture pode ser revogada e restaurada; a fonte
  // pendente acima ainda não tem conteúdo elegível para ativação.
  const ingestedName = "Método Silva, Biblioteca de Objeções e Respostas (Kit 05)";
  const ingestedRow = page.locator("tr", { hasText: ingestedName });
  await ingestedRow.getByRole("button", { name: `Revogar a fonte ${ingestedName}` }).click();
  await expect(ingestedRow.getByRole("button", { name: `Reativar a fonte ${ingestedName}` })).toBeVisible({ timeout: 20_000 });
  await ingestedRow.getByRole("button", { name: `Reativar a fonte ${ingestedName}` }).click();
  await expect(ingestedRow.getByRole("button", { name: `Revogar a fonte ${ingestedName}` })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(ingestedRow.getByRole("button", { name: `Revogar a fonte ${ingestedName}` })).toBeVisible();
  await expect(row).toBeVisible();
});

test("visitante compara planos, explora as perguntas e valida os formulários sem enviar dados", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "FAQ", exact: true }).click();
  const questions = page.locator("details");
  expect(await questions.count()).toBeGreaterThanOrEqual(4);
  for (const item of await questions.all()) {
    const summary = item.locator("summary");
    await summary.click();
    await expect(item.locator("p")).toBeVisible();
    await summary.click();
    await expect(item.locator("p")).toBeHidden();
  }
  await page.getByRole("link", { name: "Planos e preços" }).click();
  // D-V2-254: o site mostra só o preço de entrada. O plano sai na proposta, depois da demonstração.
  await expect(page.locator("#implantacao")).toContainText("R$ 397");
  await expect(page.locator("#implantacao")).not.toContainText(/R\$ (?:897|1\.597|990)/);
  await page.getByRole("link", { name: "Agendar demonstração" }).click();
  await expect(page.locator("#agendar").getByLabel("Com especialista")).toBeChecked();
  await expect(page.locator("#agendar [name=plan]")).toHaveCount(0);
  // D-V2-252: o catálogo em dólar saiu da página. A contratação é por proposta.
  await expect(page.locator(".br-usd")).toHaveCount(0);
  await expect(page.getByText("O site não faz cobrança automática.", { exact: false })).toBeVisible();
  await page.goto("/signup");
  await expect(page).toHaveURL(/\/signup$/);
  for (const link of ["Entrar", "Esqueceu a senha?", "Entrar", "Criar conta"]) {
    const email = page.locator('input[type="email"]');
    await email.fill("incompleto");
    await page.locator('button[type="submit"]').click();
    await expect(email).toBeFocused();
    await page.getByRole("link", { name: link, exact: true }).click();
  }
  await expect(page).toHaveURL(/\/signup$/);
});

test("integração CRM desativada recusa todas as operações antes de qualquer ação", async ({ request }) => {
  for (const operation of ["admission", "chat", "video-session", "revoke"]) {
    const result = await request.post(`/api/closers/billion/${operation}`, { data: {}, maxRedirects: 0 });
    expect(result.status(), operation).toBe(503);
    expect(await result.json()).toEqual({ error: "closer_unavailable" });
  }
});

test("Mary ensaia Term Life e IUL em três idiomas sem abrir uma sala", async ({ page }) => {
  await login(page);
  await page.goto(`/agentes/${RAFAELA_ID}/testar`);
  const room = page.getByRole("region", { name: "Term Life e IUL", exact: true });
  const requests: string[] = [];
  page.on("request", req => { if (req.method() === "POST") requests.push("POST"); });
  const button = (name: string) => room.getByRole("button", { name, exact: true });
  await button("Ensaiar apresentação").click();
  await expect(button("Voltar")).toBeDisabled();
  for (let step = 1; step <= 9; step++) {
    await expect(room.getByText(`${step} / 9`, { exact: true })).toBeVisible();
    await button(step === 9 ? "Recomeçar" : "Avançar").click();
  }
  await button("Term Life").click();
  await expect(room.getByRole("heading", { name: "Term Life", exact: true })).toBeVisible();
  await button("IUL").click();
  await expect(room.getByText("5 / 9", { exact: true })).toBeVisible();
  await button("Comparar").click();
  await expect(room.getByText("7 / 9", { exact: true })).toBeVisible();
  const capture = async (name: string) => {
    if (process.env.QA_CAPTURE_LIFE === "1") {
      // Capture apenas o roteiro sintético. Nenhuma barra de conta ou cadastro.
      await room.screenshot({
        path: resolve(import.meta.dirname, "../../../artifacts/qa-2026-12-12", name + ".png"),
        animations: "disabled", style: ".topbar, nextjs-portal { visibility: hidden !important; }",
      });
    }
  };
  await capture("08-comparar");
  for (const [language, width] of [["english", 1280], ["spanish", 390], ["portuguese", 390]] as const) {
    await page.setViewportSize({ width, height: 844 });
    await room.getByLabel("Idioma do ensaio").selectOption(language);
    await expect(room.getByText("7 / 9", { exact: true })).toBeVisible();
    await expect(room.locator("details")).toHaveCount(3);
    for (const faq of await room.locator("details").all()) {
      await faq.locator("summary").click();
      await expect(faq.locator("p")).toBeVisible();
    }
    expect(await room.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await button("IUL").click();
  await button("Avançar").click();
  await capture("09-custos-mobile");
  const results = await new AxeBuilder({ page }).include('section[aria-labelledby="life-title"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.map(rule => rule.id)).toEqual([]);
  await button("Sair do ensaio").click();
  await expect(room.locator("article")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("administrador percorre o painel, simula proposta, confere histórico e encerra a sessão", async ({ page }) => {
  await login(page);
  const visit = async (path: string) => {
    await page.locator(`aside a[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(path + "$"));
  };
  await test.step("Agente, idioma e proposta sem disparo", async () => {
    await visit("/agentes");
    await page.locator(`a[href="/agentes/${RAFAELA_ID}/testar"]`).click();
    await expect(page.getByText("A apresentação é simulada", { exact: false })).toBeVisible();
    const languages = page.locator("#video-language");
    for (const value of ["english", "spanish", "portuguese"]) {
      await languages.selectOption(value);
      await expect(languages).toHaveValue(value);
    }
    const submit = page.getByRole("button", { name: "Simular proposta" });
    await submit.click();
    await expect(page.locator("#proposal-company")).toBeFocused();
    await page.locator("#proposal-company").fill("Oficina de testes");
    await page.locator("#proposal-email").fill("cliente-qa@example.invalid");
    for (const index of [1, 2, 0]) await page.locator("#proposal-plan").selectOption({ index });
    await submit.click();
    await expect(page.getByText("Simulação concluída.", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "← Agentes" }).click();
  });
  await test.step("Limite de conteúdo por bytes e histórico", async () => {
    await visit("/conhecimento");
    const field = page.locator("#source-content");
    const create = page.getByRole("button", { name: /Cadastrar/ });
    await page.locator("#source-name").fill("Limite de teste");
    await field.fill("🙂".repeat(4985));
    await expect(create).toBeDisabled();
    await expect(page.getByText("Divida o conteúdo em mais de uma fonte.", { exact: false })).toBeVisible();
    await field.fill("🙂".repeat(4984));
    await expect(create).toBeEnabled();
    await visit("/conversas");
    const detail = page.locator('main a[href^="/conversas/"]').first();
    if (await detail.count()) {
      await detail.click();
      await expect(page).toHaveURL(/\/conversas\/[^/]+$/);
      await page.getByRole("link", { name: "← Conversas" }).click();
      await expect(page).toHaveURL(/\/conversas$/);
    } else {
      console.log("Histórico local sem registro para detalhar");
      await expect(page.getByRole("heading", { name: "Conversas", exact: true })).toBeVisible();
    }
  });
  await test.step("Perfil, retorno do checkout e saída", async () => {
    await visit("/configuracoes");
    await page.locator("#default_language").selectOption({ index: 1 });
    await page.locator("#default_timezone").selectOption({ index: 1 });
    await page.locator("#legal_name").fill("");
    await page.getByRole("button", { name: "Salvar alterações" }).click();
    await expect(page.locator("#legal_name")).toBeFocused();
    await page.goto("/configuracoes?billing_success=1");
    await expect(page.getByRole("heading", { name: "Plano e cobrança" })).toBeVisible();
    await expect(page.getByText(/assinatura confirmada|pagamento confirmado/i)).toHaveCount(0);
    const pricing = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Ver todos os planos" }).click();
    const tab = await pricing;
    await expect(tab).toHaveURL(/\/precos$/);
    await expect(tab.getByRole("link", { name: "Agendar demonstração" })).toHaveCount(1);
    await tab.close();
    await visit("/dashboard");
    await page.getByRole("button", { name: "Sair da conta" }).click();
    await expect(page).toHaveURL(/\/login$|^http:\/\/localhost:3101\/$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});

async function login(page: import("@playwright/test").Page): Promise<void> {
  observePasswordRequests(page);
  if (fixtureAuthCookies.length > 0) {
    await page.context().addCookies(fixtureAuthCookies);
    // /login renders its form even with valid auth. Verify the cached real
    // session at a protected route instead of submitting the password again.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Central da sua operação de conversa." })).toBeVisible();
    fixtureAuthCookies = (await page.context().cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
    expect(fixtureAuthCookies.length > 0, "a sessão real reutilizada deve permanecer válida").toBe(true);
    return;
  }
  await page.goto("/login");
  await page.fill('input[type="email"]', E2E_TENANT_ADMIN_EMAIL);
  await page.fill('input[type="password"]', E2E_TENANT_ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  fixtureAuthCookies = (await page.context().cookies()).filter((cookie) => cookie.name.startsWith("sb-"));
}
