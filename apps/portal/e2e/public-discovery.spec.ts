import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const CANONICAL_ORIGIN = "https://closer.axtroai.com";
const ACCESSIBILITY_SCANNED_PATHS = ["/", "/precos", "/login", "/signup", "/recuperar-senha", "/termos", "/privacidade"] as const;
const PUBLIC_DOCUMENTS = ["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt", "/termos", "/privacidade"] as const;
const CRAWL_EXCLUDED_PATHS = ["/dashboard", "/agentes", "/conversas", "/conhecimento", "/configuracoes", "/auth/", "/api/", "/rosto-agente"] as const;
const NO_INDEX_AUTH_PATHS = ["/login", "/signup", "/recuperar-senha", "/nova-senha"] as const;
const FORBIDDEN_STRUCTURED_DATA_KEYS = new Set(["aggregaterating", "review", "ratingvalue", "guarantee"]);

function canonicalUrl(path: "/" | "/precos") {
  return path === "/" ? CANONICAL_ORIGIN : `${CANONICAL_ORIGIN}${path}`;
}

async function expectCanonicalMetadata(page: Page, path: "/" | "/precos") {
  await expect(page).toHaveTitle(/Axtro Closer AI Human/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonicalUrl(path));
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /index, follow/i);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /Axtro/);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonicalUrl(path));
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
}

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function expectKeyboardReachableCta(page: Page) {
  const demoCta = page.getByRole("link", { name: "Ver planos", exact: true });
  await page.locator("body").focus();

  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press("Tab");
    if (await demoCta.evaluate((element) => document.activeElement === element)) {
      await expect(demoCta).toBeFocused();
      expect(await demoCta.evaluate((element) => {
        const style = getComputedStyle(element);
        return style.outlineStyle !== "none" && style.outlineWidth !== "0px";
      })).toBe(true);
      return;
    }
  }

  throw new Error("CTA público não foi alcançável por teclado.");
}

function assertNoForbiddenStructuredData(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertNoForbiddenStructuredData);
    return;
  }

  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      expect(FORBIDDEN_STRUCTURED_DATA_KEYS.has(key.toLowerCase()), `Structured data não pode declarar ${key}`).toBe(false);
      if (key === "@type") {
        expect(child, "Structured data não pode declarar Review").not.toBe("Review");
      }
      assertNoForbiddenStructuredData(child);
    }
  }
}

function hasStructuredDataType(value: unknown, type: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasStructuredDataType(item, type));
  if (value === null || typeof value !== "object") return false;

  for (const [key, child] of Object.entries(value)) {
    if (key === "@type" && child === type) return true;
    if (hasStructuredDataType(child, type)) return true;
  }
  return false;
}

for (const viewport of [
  { name: "desktop", width: 1280, height: 800 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(`superfícies públicas em ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("landing e preços preservam metadata, conteúdo verificável e navegação por teclado", async ({ page }) => {
      await page.goto("/", { waitUntil: "domcontentloaded", timeout: 8_000 });
      await expectCanonicalMetadata(page, "/");
      await expect(page).toHaveTitle("Axtro Closer AI Human | Closer de IA em vídeo com controle");
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Axtro Closer AI Human | Closer de IA em vídeo com controle");
      await expect(page.getByRole("heading", { name: "“Achei caro.” E agora?" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Explorar a demonstração" })).toBeVisible();
      await expect(page.getByText("IA sempre identificada", { exact: true })).toBeVisible();
      const lia = page.getByAltText("Lia, closer de IA da Axtro");
      await expect(lia).toBeVisible();
      await expect(lia).toHaveAttribute("src", /lia\.webp/);
      await expect(page.getByRole("heading", { name: /O que você precisa saber/i })).toBeVisible();
      await expect(page.locator("#faq details").first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectKeyboardReachableCta(page);

      const structuredData = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(structuredData.length).toBeGreaterThan(0);
      const parsedStructuredData = structuredData.map((document) => JSON.parse(document));
      parsedStructuredData.forEach(assertNoForbiddenStructuredData);
      expect(parsedStructuredData.some((document) => hasStructuredDataType(document, "FAQPage"))).toBe(true);

      await page.goto("/precos");
      await expectCanonicalMetadata(page, "/precos");
      await expectNoHorizontalOverflow(page);
      await expect(page.getByRole("link", { name: /^Pedir proposta / })).toHaveCount(3);
    });

    test("exemplos e pedido de implantação funcionam sem iniciar chamadas nem enviar dados", async ({ page, baseURL }) => {
      const effects: string[] = [];
      await page.context().route(/^https?:/, async route => {
        const request = route.request();
        if (new URL(request.url()).origin !== baseURL || request.method() !== "GET") {
          effects.push(request.method());
          return route.abort();
        }
        return route.continue();
      });
      await page.goto("/");
      const stage = page.locator(".studio");
      await expect(stage).toContainText("Lia · IA da Axtro");
      await expect(stage.locator("select")).toHaveCount(0);
      await expect(page.getByText(/escolha português do Brasil ou mandarim/i)).toHaveCount(0);
      await expect(stage).toContainText("Conversa ao vivo indisponível");
      await expect(stage.getByRole("button", { name: "Conversar com a Lia" })).toHaveCount(0);
      await expect(stage.locator("video")).toBeHidden();
      await expect(stage.getByRole("link", { name: "Assistir ao exemplo de 18 s" })).toHaveAttribute("href", "#teste");
      await expect(page.locator("#como-funciona li")).toHaveCount(3);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(stage.locator(".studio-plane")).toHaveCSS("transform", "none");
      await expect(page.locator("#closer-hero-title em span").first()).toHaveCSS("animation-name","none");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.getByRole("link", { name: "Exemplos", exact: true }).click();
      const dialogue = page.locator(".example-dialogue");
      await expect(dialogue).toContainText("Quanto vou economizar");
      for (const [sector, answer] of [["Seguros", "profissional licenciado"], ["Software", "Qual CRM"]] as const) {
        const button = page.getByRole("button", { name: sector, exact: true });
        await button.press("Enter");
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(dialogue).toContainText(answer);
      }
      await expectNoHorizontalOverflow(page);
      await expect(page.locator(".landing-nav .closer-symbol")).toBeVisible();
      await expect(page.locator("main > section:first-of-type #teste video")).toHaveCount(1);
      await expect(page.locator("main > section:nth-of-type(2) #lia")).toHaveCount(1);
      await expect(page.getByRole("link", { name: "Agendar com especialista" })).toHaveAttribute("href", "#agendar");
      const meeting = page.locator("#teste");
      const video = meeting.locator("video");
      await expect(video).toHaveAttribute("preload", "none");
      expect(await video.evaluate(el => (el as HTMLVideoElement).paused)).toBe(true);
      await expect(meeting).toContainText("Personagens fictícios");
      await meeting.getByRole("button", { name: "Assistir à reunião" }).click();
      await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
      await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).textTracks[0]?.cues?.length ?? 0)).toBeGreaterThan(4);
      expect(await video.evaluate(el => (el as HTMLVideoElement).videoWidth)).toBeGreaterThanOrEqual(1280);
      const chapters = meeting.locator(".meeting-steps button");
      await expect(chapters).toHaveCount(3);
      const caption = () => video.evaluate(el => {
        const cue = (el as HTMLVideoElement).textTracks[0]?.activeCues?.[0];
        return cue instanceof VTTCue ? cue.text : "";
      });
      await chapters.first().press("Enter");
      await expect.poll(caption).toContain("Achei caro");
      await chapters.nth(1).click();
      await expect.poll(caption).toContain("treinamento");
      await expect(chapters.nth(1)).toHaveAttribute("aria-current","step");
      await meeting.locator("summary").click();
      await expect(meeting.locator("dl")).toContainText("proposta");
      if (viewport.name === "mobile") await page.setViewportSize({ width: 390, height: 667 });
      await chapters.last().click();
      await expect(video).toBeInViewport();
      await expect.poll(caption).toContain("Pode mandar a proposta");
      if (viewport.name === "mobile") await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await expectNoHorizontalOverflow(page);
      await page.locator("#sistema").scrollIntoViewIfNeeded();
      await page.locator("#implantacao").scrollIntoViewIfNeeded();
      await expect.poll(() => video.evaluate(el => (el as HTMLVideoElement).paused)).toBe(true);
      await page.getByRole("link", { name: "Pedir proposta Comercial" }).click();
      await stage.getByRole("link", { name: "Falar com especialista" }).click();
      await expect(page.locator("#agendar").getByLabel("Com especialista")).toBeChecked();
      const booking = page.locator("#agendar");
      await expect(booking.getByRole("group", {name:"Escolha a data da ligação"})).toBeVisible();
      await expect(booking.getByLabel("Empresa")).toHaveCount(0);
      const days = booking.locator('button[aria-pressed]:enabled');
      if (!await days.count()) await booking.getByRole("button", {name:"Próximo mês"}).click();
      await days.first().click();
      const free = booking.getByRole("group", {name:"Horários livres"});
      await expect(free.getByRole("button")).toHaveCount(16);
      await expect(free.getByText("12:00")).toHaveCount(0);
      await free.getByRole("button", {name:"10:00"}).click();
      await expect(booking.locator('input[name=period]')).toHaveValue("10:00");
      await booking.getByLabel("Telefone com DDD").fill("123");
      await expect(booking.getByRole("button", {name:"Confirmar agendamento"})).toBeDisabled();
      await booking.getByLabel("Telefone com DDD").fill("(11) 91234-5678");
      await expect(booking.getByRole("button", {name:"Confirmar agendamento"})).toBeEnabled();
      await expect(booking.getByRole("checkbox")).not.toBeChecked();
      await page.getByRole("link", { name: "Ver planos para a minha empresa" }).click();
      await expect(page).toHaveURL(/\/precos#implantacao$/);
      const cards = page.locator(".br-options article");
      await expect(cards).toHaveCount(3);
      for (const [index, total] of ["1.387", "1.887", "2.587"].entries()) {
        await expect(cards.nth(index)).toContainText("R$ " + total);
      }
      const result = page.locator(".br-result");
      const range = page.getByRole("slider", { name: /Conversas por mês/ });
      await expect(result).toContainText("1 venda adicional");
      await range.press("ArrowRight");
      await expect(result).toContainText("Comercial");
      await expect(result).toContainText("2 vendas adicionais");
      const margin = page.getByLabel("Margem por venda");
      await margin.fill("0");
      await expect(result).toContainText("Informe a margem");
      await margin.fill("250");
      await expect(result).toContainText("4 vendas adicionais");
      await range.press("End");
      await expect(result).toContainText("sob medida");
      await range.press("ArrowLeft");
      await expect(result).toContainText("Equipe");
      await page.getByLabel("Duração por conversa").selectOption("8");
      await expect(result).toContainText("sob medida");
      await page.getByRole("link", { name: "Quero uma proposta para este cenário" }).click();
      const form = page.getByRole("form", { name: "Contato com a Axtro" });
      await expect(form.locator("input[name=plan]")).toHaveValue("Sob medida");
      await page.getByRole("link", { name: "Pedir proposta Comercial" }).click();
      await expect(form.locator("input[name=plan]")).toHaveValue("Comercial");
      await expect(form.getByLabel("Proposta")).toBeChecked();
      await expect(form.getByRole("group", {name:"Escolha a data da ligação"})).toHaveCount(0);
      await form.getByRole("checkbox").check();
      await form.getByLabel("Com especialista").check();
      await expect(form.getByRole("checkbox")).not.toBeChecked();
      await expect(form.getByLabel("Com especialista")).toBeChecked();
      await expect(form.getByRole("group", {name:"Escolha a data da ligação"})).toBeVisible();
      await expect(form.getByRole("button", { name: "Confirmar agendamento" })).toBeVisible();
      await expect(form.locator("input[name=plan]")).toHaveValue("Comercial");
      await page.getByRole("link", { name: "Pedir proposta Comercial" }).click();
      await expect(form.getByLabel("Proposta")).toBeChecked();
      await expect(form.getByRole("group", {name:"Escolha a data da ligação"})).toHaveCount(0);
      await expect(form.getByRole("checkbox")).not.toBeChecked();
      await form.getByRole("button", { name: "Pedir proposta" }).click();
      await expect(form.getByLabel("Seu nome")).toBeFocused();
      await expectNoHorizontalOverflow(page);
      expect(effects).toEqual([]);
    });
  });
}

test("a reunião mantém a transcrição se o vídeo falhar e permite tentar outra vez", async ({ page }) => {
  await page.route("**/digital-human/reuniao.mp4", route => route.abort());
  await page.goto("/#teste");
  const scene = page.locator("#teste");
  await scene.getByRole("button", {name:"Assistir à reunião"}).click();
  await expect(scene.getByRole("alert")).toContainText("O vídeo não carregou");
  await scene.locator("summary").click();
  await expect(scene.locator("dd").last()).toContainText("proposta");
  await page.unroute("**/digital-human/reuniao.mp4");
  await scene.getByRole("button", {name:"tente novamente"}).click();
  await expect.poll(() => scene.locator("video").evaluate(el => (el as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await expect(scene.getByRole("alert")).toHaveCount(0);
});

test("sem JavaScript o pedido permanece disponível sem atribuir opções ao visitante", async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto("/#teste", { waitUntil: "networkidle" });
    await expect(page.locator("#teste video")).toHaveAttribute("controls","");
    await expect(page.locator("#teste .meeting-steps")).toBeHidden();
    await page.locator("#teste summary").click();
    await expect(page.locator("#teste dd").last()).toContainText("proposta");
    await page.goto("/precos#implantacao");
    const proposal = page.locator("#agendar");
    await expect(proposal.getByRole("checkbox")).not.toBeChecked();
    const href = await proposal.getByRole("link", { name: "Abrir pedido no e-mail" }).getAttribute("href");
    const draft = new URL(href ?? "");
    expect(draft.protocol).toBe("mailto:");
    expect(draft.searchParams.get("body")).toContain("proposta");
    expect(draft.searchParams.get("body")).not.toMatch(/CRM|Volume mensal/);
  } finally {
    await page.close();
  }
});

test("documentos e endpoints de descoberta são públicos, consistentes e sem superfície privada", async ({ request }) => {
  const documents = new Map<string, string>();

  for (const path of PUBLIC_DOCUMENTS) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} deve responder sem redirecionar`).toBe(200);
    expect(response.headers().location, `${path} não deve redirecionar`).toBeUndefined();
    documents.set(path, await response.text());
  }

  const robots = documents.get("/robots.txt") ?? "";
  expect(robots).toMatch(/User-Agent:\s*GPTBot\s*\nDisallow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*ClaudeBot\s*\nDisallow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*Google-Extended\s*\nDisallow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*CCBot\s*\nDisallow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*OAI-SearchBot\s*\nAllow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*Claude-SearchBot\s*\nAllow:\s*\//i);
  expect(robots).toMatch(/User-Agent:\s*Claude-User\s*\nAllow:\s*\//i);
  expect(robots).toContain(`${CANONICAL_ORIGIN}/sitemap.xml`);

  // RFC 9309: um bot com bloco próprio usa SÓ esse bloco, sem herdar o
  // disallow do "*": cada bloco "allow" precisa repetir os paths privados
  // (achado da revisão da Auditoria 360, corrigido junto com robots.ts).
  for (const bot of ["OAI-SearchBot", "Claude-SearchBot", "Claude-User"] as const) {
    const block = robots.match(new RegExp(`User-Agent:\\s*${bot}\\s*\\n([\\s\\S]*?)(?=\\n\\s*\\n|User-Agent:|$)`, "i"))?.[1] ?? "";
    CRAWL_EXCLUDED_PATHS.forEach((path) =>
      expect(block, `${bot} deve excluir ${path}`).toMatch(new RegExp(`Disallow:\\s*${path.replace(/\//g, "\\/")}`, "i")),
    );
  }

  const sitemap = documents.get("/sitemap.xml") ?? "";
  expect(sitemap).toContain(`${CANONICAL_ORIGIN}/precos`);
  expect(sitemap).toContain(`${CANONICAL_ORIGIN}/termos`);
  expect(sitemap).toContain(`${CANONICAL_ORIGIN}/privacidade`);
  [...CRAWL_EXCLUDED_PATHS, ...NO_INDEX_AUTH_PATHS].forEach((path) => expect(sitemap, `Sitemap não pode publicar ${path}`).not.toContain(path));

  for (const path of ["/llms.txt", "/llms-full.txt"] as const) {
    const document = documents.get(path) ?? "";
    expect(document).toContain(CANONICAL_ORIGIN);
    expect(document).not.toContain("railway.app");
  }
});

/**
 * Auditoria de acessibilidade real (achado de sessão, D-V2-184: "audite como
 * um usuário real" incluía usuários com leitor de tela ou navegação por
 * teclado, não só quem enxerga um screenshot). axe-core (open source, Deque
 * Systems, o motor por trás do Lighthouse/DevTools do Chrome) contra as
 * regras WCAG 2.1 A/AA em cada superfície pública que não exige sessão --
 * exatamente as páginas que um visitante anônimo, incluindo alguém usando
 * tecnologia assistiva, encontra antes de decidir confiar na empresa. Zero
 * violação é o padrão: uma nova falhando aqui é sempre um achado real.
 *
 * `waitUntil: "networkidle"` é deliberado, não `"domcontentloaded"`: um
 * scan disparado ANTES da hidratação do React terminar pegou um falso
 * positivo real nesta própria sessão -- `.submit-button` (login/signup/
 * recuperar-senha) foi flagrado com contraste insuficiente porque o axe
 * mediu a cor renderizada num frame intermediário da hidratação (uma
 * mistura transitória de opacidade, nunca visível de fato pra um usuário
 * real), não a cor final e estável do botão habilitado. `networkidle`
 * garante que o JS carregou e a hidratação já assentou antes do axe medir.
 *
 * A rolagem até o fim antes de escanear é o mesmo tipo de correção, achado
 * na mesma rodada: a landing usa `.reveal` (globals.css, "o baseline sem
 * JavaScript precisa continuar legível"), opacity:0 de propósito até o
 * IntersectionObserver confirmar que o card entrou na tela -- sem rolar, o
 * axe mede cards abaixo da dobra ainda em opacity:0 (nunca visíveis de fato
 * pra um usuário que não rolou até lá) e aponta "contraste insuficiente"
 * num texto que literalmente não está sendo mostrado ainda.
 */
for (const path of ACCESSIBILITY_SCANNED_PATHS) {
  test(`${path} não tem violação de acessibilidade WCAG 2.1 A/AA detectável automaticamente`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(900); // maior que a transition-delay/duration de .reveal (800ms)
    await page.evaluate(() => window.scrollTo(0, 0));
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const summary = results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    }));
    expect(summary, `${path} tem violações de acessibilidade: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
  });
}

test("demo pública isola contextos, não autentica e não alcança efeitos externos", async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const observedRequests: string[] = [];
  pageA.on("request", (request) => observedRequests.push(request.url()));
  pageB.on("request", (request) => observedRequests.push(request.url()));

  try {
    await pageA.goto("/");
    await pageA.getByRole("button", { name: "Explorar a demonstração" }).click();
    await expect(pageA).toHaveURL(/\/demo$/);
    await expect(pageA.getByRole("heading", { name: /Entenda a operação antes/i })).toBeVisible();
    await expect(pageA.getByText("Simulação isolada", { exact: true }).first()).toBeVisible();

    const cookiesA = await contextA.cookies();
    const demoCookieA = cookiesA.find((cookie) => cookie.name === "axtro_public_demo");
    expect(demoCookieA).toBeDefined();
    expect(demoCookieA?.httpOnly).toBe(true);
    expect(demoCookieA?.secure).toBe(true);
    expect(demoCookieA?.sameSite).toBe("Lax");
    expect(demoCookieA?.path).toBe("/demo");
    expect(demoCookieA?.expires).toBeGreaterThan(Date.now() / 1_000);
    expect(demoCookieA?.expires).toBeLessThanOrEqual(Date.now() / 1_000 + 900);
    expect(cookiesA.some((cookie) => cookie.name.startsWith("sb-"))).toBe(false);

    await pageA.getByRole("button", { name: /Agente/i }).click();
    await expect(pageA.getByRole("heading", { name: /Raissa representa/i })).toBeVisible();
    await pageA.reload();
    await expect(pageA.getByRole("heading", { name: /Raissa representa/i })).toBeVisible();

    await pageB.goto("/");
    await pageB.getByRole("button", { name: "Explorar a demonstração" }).click();
    await expect(pageB).toHaveURL(/\/demo$/);
    await expect(pageB.getByRole("heading", { name: /Entenda a operação antes/i })).toBeVisible();
    const cookiesB = await contextB.cookies();
    const demoCookieB = cookiesB.find((cookie) => cookie.name === "axtro_public_demo");
    expect(demoCookieB).toBeDefined();
    expect(
      demoCookieB?.value !== demoCookieA?.value,
      "sessões devem usar estados distintos sem imprimir os tokens assinados",
    ).toBe(true);
    expect(cookiesB.some((cookie) => cookie.name.startsWith("sb-"))).toBe(false);

    for (const forbiddenText of [
      "Administrador",
      "Convidar membro",
      "Google Calendar",
      "Ativar agente",
      "Excluir agente",
      "Contratar plano",
    ]) {
      await expect(pageB.getByText(forbiddenText, { exact: true })).toHaveCount(0);
    }

    const protectedPage = await contextB.newPage();
    await protectedPage.goto("/dashboard");
    await expect(protectedPage).toHaveURL(/\/login/);
    await protectedPage.close();

    const externalEffectPattern = /supabase|openrouter|tavus|recall|stripe|resend|googleapis/i;
    expect(observedRequests.filter((url) => externalEffectPattern.test(new URL(url).hostname))).toEqual([]);
    expect(observedRequests.filter((url) => new URL(url).pathname.startsWith("/api/"))).toEqual([]);

    await pageA.getByRole("button", { name: "Sair da demonstração" }).click();
    await expect(pageA).toHaveURL(/\/$/);
    const cookiesAfterExit = await contextA.cookies();
    expect(cookiesAfterExit.some((cookie) => cookie.name === "axtro_public_demo")).toBe(false);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("bypass da demo é exato e prefixos parecidos continuam protegidos", async ({ request }) => {
  for (const path of ["/demo", "/demo/guia"] as const) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} não pode redirecionar para auth`).not.toBe(307);
    expect(response.headers().location).toBeUndefined();
  }

  for (const path of ["/demolition", "/demo.evil", "/demographic", "/dashboard"] as const) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} deve permanecer protegido`).toBe(307);
    expect(response.headers().location).toMatch(/\/login/);
  }
});


for (const viewport of [{width: 1280, height: 900}, {width: 390, height: 844}]) {
  test(`demo ativa e encerrada acessível em ${viewport.width}px`, async ({ browser }) => {
    const context = await browser.newContext({viewport});
    const page = await context.newPage();
    try {
      await page.goto("/");
      await page.getByRole("button", {name: "Explorar a demonstração"}).click();
      await expect(page.getByRole("heading", {name: /Entenda a operação antes/i})).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const active = await new AxeBuilder({page}).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(active.violations, JSON.stringify(active.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)})))).toEqual([]);
      const budget = page.locator("aside strong");
      await expect(budget).toHaveText("12");
      // Exercise the real bounded endpoint instead of mocking a terminal UI.
      for (let remaining = 11; remaining >= 0; remaining--) {
        await page.getByRole("button", {name: "Recomeçar percurso"}).click();
        await expect(budget).toHaveText(String(remaining));
      }
      await page.getByRole("button", {name: "Recomeçar percurso"}).click();
      await expect(page.getByRole("heading", {name: "A simulação terminou sem persistir dados."})).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const ended = await new AxeBuilder({page}).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(ended.violations, JSON.stringify(ended.violations.map(({id, nodes}) => ({id, targets: nodes.map(node => node.target)})))).toEqual([]);
      await expect(page.getByRole("button", {name: "Iniciar nova sessão"})).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

for (const width of [1280, 390]) {
  test("Mary atende sem mídia na demonstração e protege a chamada real em " + width, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    const failures: string[] = [];
    const external: string[] = [];
    page.on("pageerror", () => failures.push("script"));
    await page.context().route(/^https?:/, async route => {
      if (new URL(route.request().url()).origin === baseURL) return route.continue();
      external.push("request");
      return route.abort();
    });
    const capture = async (name: string) => {
      await expectNoHorizontalOverflow(page);
      if (process.env.QA_VISUAL === "1") await page.screenshot({
        path: "/tmp/mary-" + name + "-" + width + ".png",
        animations: "disabled",
        fullPage: name === "comparar" || name === "iul",
      });
    };
    await page.goto("/login", { waitUntil: "networkidle" });
    await capture("acesso");
    await page.goto("/precos", { waitUntil: "networkidle" });
    await capture("precos");
    await page.goto("/", { waitUntil: "networkidle" });
    await capture("inicio");
    await expect(page.locator("a[href='/demo/mary'], .insurance-sample")).toHaveCount(0);
    await expect(page.getByText("Seguro de vida com Mary")).toHaveCount(0);
    await page.goto("/demo/mary", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/demo\/mary$/);
    const posts: string[] = [];
    page.on("request", req => { if (req.method() === "POST") posts.push("POST"); });
    await expect(page.getByText(/sou a Mary, assistente de IA/)).toBeVisible();
    await page.getByRole("button", { name: "Comparar Term Life e IUL" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Compare a mesma necessidade" })).toBeFocused();
    await capture("comparar");
    const submit = page.getByRole("button", { name: "Perguntar" });
    expect(await submit.evaluate(button => {
      const text = document.createRange();
      text.selectNodeContents(button);
      return text.getClientRects().length;
    })).toBe(1);
    const axe = await new AxeBuilder({page}).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(axe.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
    await page.getByRole("button", { name:"IUL", exact:true }).click();
    await page.getByRole("button", { name:"Custos e piso" }).click();
    await expect(page.getByText(/os custos podem reduzir o saldo/)).toBeVisible();
    await capture("iul");
    await page.getByRole("button", { name: "Próximo passo" }).click();
    await expect(page.getByText("Para levar ao agente licenciado")).toBeVisible();
    await page.getByRole("textbox").fill("Quanto custa para mim?");
    await page.getByRole("button", { name: "Perguntar" }).click();
    await expect(page.getByText(/Para avaliar opções e preços/)).toBeVisible();
    await page.getByRole("textbox").fill("Não quero continuar");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await page.getByRole("button", { name: "Recomeçar demonstração" }).click();
    await page.getByRole("button", { name: "Encerrar", exact: true }).click();
    await expect(page.getByText("Até a próxima.")).toBeVisible();
    await page.goto("/atendimento/mary#" + "b".repeat(64));
    await expect(page.getByText(/sala de vídeo está indisponível/)).toBeVisible();
    await expect(page).toHaveURL(/\/atendimento\/mary$/);
    await expect(page.locator("iframe,video,audio")).toHaveCount(0);
    await page.goto("/atendimento/mary");
    await expect(page.getByText(/Abra o convite completo/)).toBeVisible();
    expect({failures, external, posts}).toEqual({failures:[], external:[], posts:[]});
  });
}

test("Mary usa somente voz local, interrompe a fala anterior e recupera falhas", async ({ page }) => {
  await page.addInitScript(() => {
    let previous: SpeechSynthesisUtterance | undefined;
    let available = true;
    let count = 0;
    const record = (event: string) => {
      document.body.dataset.speech = (document.body.dataset.speech ?? "") + event;
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class {} });
    Object.defineProperty(window, "speechSynthesis", { value: {
      getVoices: () => [
        { name: "Maria", lang: "pt-BR", localService: false },
        { name: "Maria", lang: "pt-PT", localService: true },
        ...(available ? [{ name: "Luciana", lang: "pt-BR", localService: true }] : []),
      ],
      speak: (audio: SpeechSynthesisUtterance) => {
        if (++count === 3) {
          available = false;
          throw new Error("local playback failed");
        }
        record(audio.voice?.name ?? "unknown");
        previous = audio;
      },
      cancel: () => {
        record("|");
        const stale = previous;
        queueMicrotask(() => stale?.onerror?.call(stale, new Event("error") as SpeechSynthesisErrorEvent));
      },
    } });
  });
  await page.goto("/demo/mary", { waitUntil: "networkidle" });
  const play = page.getByRole("button", { name: "Ouvir Mary" });
  await play.click();
  await page.getByRole("button", { name: "Proteger minha família" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-speech", "Luciana|Luciana");
  await page.getByRole("button", { name: "Desligar voz" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-speech", "Luciana|Luciana|");
  await play.click();
  await expect(page.getByText(/A leitura foi interrompida/)).toBeVisible();
  await play.click();
  await expect(page.getByText(/Não encontrei uma voz local/)).toBeVisible();
  await page.getByRole("button", { name: "Term Life", exact: true }).click();
  await expect(page.getByText(/O Term Life protege/)).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-speech", "Luciana|Luciana|");
});
