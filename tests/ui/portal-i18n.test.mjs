import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import schema from "../../apps/portal/src/lib/lia/consent.schema.json" with { type: "json" };
import { normalizePhone, plans } from "../../apps/portal/src/app/contato/contract.ts";
import { createDelivery } from "../../apps/portal/src/app/contato/delivery.ts";
import * as en from "../../apps/portal/src/app/i18n/en.ts";
import * as es from "../../apps/portal/src/app/i18n/es.ts";
import { countryForAddress, clientAddress, visitorMarket, visitorOrigin } from "../../apps/portal/src/lib/i18n/geo.ts";
import {
  decideHome, fill, formatMoney, HOME_PATH, isCrawler, isLocalizedPublicPath, localeForCountry, marketFor,
  marketForCountry, pageLocale, PRICING_PATH, PRIVACY_PATH, TERMS_PATH,
} from "../../apps/portal/src/lib/i18n/region.ts";
import { validConsent } from "../../apps/portal/src/lib/lia/consent.ts";
import {
  CATALOG, DEDICATED, extraMinuteMargin, MINIMUM_VARIABLE_MARGIN, OFFERS, startingPrice, variableMargin,
} from "../../apps/portal/src/lib/lia/offer.ts";
import { lia, personaFor } from "../../apps/portal/src/lib/lia/persona.ts";
import { admit, issueSession, liaMarket } from "../../apps/portal/src/lib/lia/server.ts";
import { offerSchema, pricingSchema, videoSchema } from "../../apps/portal/src/lib/seo.ts";
import { createPageMetadata } from "../../apps/portal/src/lib/site.ts";

const root = new URL("../..", import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), "utf8");
const headers = (values) => new Headers(values);

test("the visitor's country chooses the language and the price table", () => {
  for (const [country, locale, market] of [
    ["BR", "pt", "br"], ["PT", "pt", "us"], ["AO", "pt", "us"],
    ["US", "en", "us"], ["CA", "en", "us"], ["GB", "en", "us"], ["DE", "en", "us"], ["JP", "en", "us"],
    ["MX", "es", "latam"], ["CO", "es", "latam"], ["AR", "es", "latam"], ["CL", "es", "latam"], ["PE", "es", "latam"],
    ["ES", "es", "us"], ["PR", "es", "us"],
  ]) {
    assert.equal(localeForCountry(country), locale, country);
    assert.equal(marketForCountry(country), market, country);
  }
  // Sem país conhecido, a tabela segue o idioma da página.
  assert.deepEqual(["pt", "en", "es"].map(locale => marketFor(locale, undefined)), ["br", "us", "latam"]);
  // Com país conhecido, o país vence o idioma: português lido nos EUA mostra dólar.
  assert.equal(marketFor("pt", "US"), "us");
  assert.equal(marketFor("en", "BR"), "br");
  assert.equal(marketFor("en", "MX"), "latam");
});

test("only the root redirects by country, and an explicit choice always wins", () => {
  const browser = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
  const visit = (changes) => decideHome({ page: "pt", userAgent: browser, unresolvedPublicAddress: false, ...changes });
  assert.equal(visit({ country: "US" }).redirect, "en");
  assert.equal(visit({ country: "MX" }).redirect, "es");
  assert.equal(visit({ country: "BR" }).redirect, undefined);
  // Sem país e sem IP público (rede local, testes), a raiz fica em português.
  assert.equal(visit({ acceptLanguage: "en-US,en;q=0.9" }).redirect, undefined);
  // Com IP público que a base não resolve, o idioma do navegador decide.
  assert.equal(visit({ unresolvedPublicAddress: true, acceptLanguage: "es-MX,es;q=0.9" }).redirect, "es");
  // Buscadores recebem cada URL no idioma dela.
  assert.equal(visit({ country: "US", userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)" }).redirect, undefined);
  // A escolha lembrada vale mais que o país.
  assert.equal(visit({ country: "US", cookie: "pt" }).redirect, undefined);
  assert.equal(visit({ country: "BR", cookie: "es" }).redirect, "es");
  // Uma URL com idioma nunca é trocada pelo país.
  assert.equal(decideHome({ page: "en", country: "BR", userAgent: browser, unresolvedPublicAddress: false }).redirect, undefined);
  // O seletor grava a escolha e limpa o parâmetro.
  assert.deepEqual(decideHome({ page: "en", requested: "pt", country: "US", userAgent: browser, unresolvedPublicAddress: false }),
    { redirect: "pt", remember: "pt" });
  assert.equal(decideHome({ page: "pt", requested: "xx", country: "BR", userAgent: browser, unresolvedPublicAddress: false }).remember, undefined);

  assert.deepEqual(["/", "/en", "/es", "/en/pricing", "/precos"].map(pageLocale), ["pt", "en", "es", undefined, undefined]);
  for (const path of ["/en/pricing", "/es/precios", "/en/opengraph-image", "/es/opengraph-image",
    "/en/terms", "/en/privacy", "/es/terminos", "/es/privacidad"]) {
    assert.equal(isLocalizedPublicPath(path), true, path);
  }
  for (const path of ["/en/dashboard", "/es/pricing", "/en/pricing/x", "/enx", "/dashboard",
    "/en/terms/x", "/es/terms", "/es/privacy", "/en/terminos", "/en/privacidade", "/en/privacy/"]) {
    assert.equal(isLocalizedPublicPath(path), false, path);
  }
  const proxy = read("apps/portal/src/proxy.ts");
  assert.match(proxy, /const page = pageLocale\(pathname\);\s+if \(page\) return localizedHome\(request, page\);/);
  assert.match(proxy, /httpOnly: true/);
  assert.match(read("apps/portal/next.config.ts"), /source: "\/:locale\(en\|es\)"/);
});

test("the country comes from the connection address and never from a header the visitor can send", () => {
  assert.equal(clientAddress("203.0.113.9, 10.0.0.1, 8.8.8.8, 10.1.1.1", null), "8.8.8.8");
  assert.equal(clientAddress(null, "192.168.0.4"), undefined);
  assert.equal(countryForAddress("8.8.8.8"), "US");
  assert.equal(countryForAddress("200.160.2.3"), "BR");
  assert.equal(countryForAddress("189.203.0.1"), "MX");
  assert.equal(countryForAddress("192.168.0.4"), undefined);
  assert.equal(countryForAddress("not-an-address"), undefined);
  assert.deepEqual(visitorOrigin(headers({ "x-forwarded-for": "10.0.0.1, 189.203.0.1" }), undefined),
    { country: "MX", unresolvedPublicAddress: false });
  assert.deepEqual(visitorOrigin(headers({}), undefined), { unresolvedPublicAddress: false });
  // Sem CDN configurado, o cabeçalho de país é ignorado.
  assert.equal(visitorOrigin(headers({ "cf-ipcountry": "MX", "x-forwarded-for": "8.8.8.8" }), undefined).country, "US");
  assert.equal(visitorOrigin(headers({ "cf-ipcountry": "MX" }), undefined).country, undefined);
  // Com o cabeçalho da borda nomeado na configuração, ele vale.
  assert.equal(visitorOrigin(headers({ "cf-ipcountry": "mx", "x-forwarded-for": "8.8.8.8" }), "CF-IPCountry").country, "MX");
  assert.equal(visitorOrigin(headers({ "x-evil": "MX", "x-forwarded-for": "8.8.8.8" }), "x-evil").country, "US");
});

test("every market sells the same allowances above the variable margin floor", () => {
  assert.deepEqual(Object.keys(CATALOG), ["br", "latam", "us"]);
  for (const [market, table] of Object.entries(CATALOG)) {
    assert.deepEqual(Object.keys(table.monthly), OFFERS.map(offer => offer.name), market);
    assert.equal(table.currency, market === "br" ? "BRL" : "USD");
    const prices = OFFERS.map(offer => table.monthly[offer.name]);
    assert.deepEqual([...prices].sort((a, b) => a - b), prices, market + " cresce do menor para o maior plano");
    assert.ok(table.dedicated.monthly > table.monthly.Equipe, market);
    for (const plan of [...OFFERS.map(offer => offer.name), DEDICATED]) {
      const margin = variableMargin(market, plan);
      assert.ok(margin >= MINIMUM_VARIABLE_MARGIN && margin < 1, `${market} ${plan} ${margin.toFixed(3)}`);
    }
    assert.ok(extraMinuteMargin(market) >= MINIMUM_VARIABLE_MARGIN, market + " minuto adicional");
  }
  for (const offer of OFFERS) {
    assert.equal(CATALOG.br.monthly[offer.name], offer.monthly);
    // A América Latina paga menos que os EUA em dólar, e o Brasil não é dólar vezes o câmbio.
    assert.ok(CATALOG.latam.monthly[offer.name] < CATALOG.us.monthly[offer.name]);
    assert.ok(CATALOG.br.monthly[offer.name] < CATALOG.us.monthly[offer.name] * 5);
  }
  assert.equal(CATALOG.br.setup, 990);
});

test("money and templates follow the market and the language", () => {
  assert.equal(formatMoney(1597, "br", "pt"), "R$ 1.597");
  assert.equal(formatMoney(2.5, "br", "pt"), "R$ 2,50");
  assert.equal(formatMoney(2497, "us", "en"), "$2,497");
  assert.equal(formatMoney(1.25, "us", "en"), "$1.25");
  assert.equal(formatMoney(997, "latam", "es"), "US$ 997");
  assert.equal(formatMoney(0.5, "latam", "es"), "US$ 0.50");
  assert.equal(formatMoney(197, "us", "pt"), "US$ 197");
  assert.equal(fill("{count} sales of {plan}, {missing}", { count: 2, plan: "Team" }), "2 sales of Team, {missing}");
});

test("the contact request records the market and reads phones the way each market writes them", async () => {
  assert.equal(normalizePhone("(11) 91234-5678"), "+5511912345678");
  assert.equal(normalizePhone("(305) 555-0142", "us"), "+13055550142");
  assert.equal(normalizePhone("+52 55 1234 5678", "latam"), "+525512345678");
  assert.equal(normalizePhone("55 1234 5678", "latam"), undefined);
  assert.equal(normalizePhone("+44 20 7946 0958", "us"), "+442079460958");
  assert.ok(plans.includes("Operação dedicada"));

  const now = new Date("2026-12-18T01:00:00Z");
  const send = (changes) => {
    const calls = [];
    const data = new FormData();
    for (const [field, value] of Object.entries({
      name: "Ana Example", email: "cliente@example.org", company: "Example LLC", intent: "info",
      consent: "contact", website: "", plan: "Operação dedicada", ...changes,
    })) data.append(field, value);
    return createDelivery()(data, {
      now, origin: "https://closer.axtroai.com", site: "same-origin", key: "fake-only", fake: false,
      hold: async () => true, confirm: async () => true,
      send: async (url, init) => { calls.push(JSON.parse(init.body)); return Response.json({ id: "00000000-0000-4000-8000-000000000000" }); },
    }).then(status => ({ status, body: calls[0] }));
  };
  const us = await send({ market: "us", locale: "en" });
  assert.equal(us.status, "accepted");
  assert.equal(us.body.subject, "Closer EUA · Pedido de proposta · Operação dedicada");
  assert.match(us.body.text, /Tabela de preços: /);
  assert.match(us.body.text, /Idioma do site: /);
  assert.match((await send({ market: "latam", locale: "es" })).body.subject, /^Closer LatAm · /);
  assert.match((await send({})).body.subject, /^Closer Brasil · /);
  assert.equal((await send({ market: "eu" })).status, "invalid");
  assert.equal((await send({ locale: "fr" })).status, "invalid");
});

test("Lia opens in the page language and quotes the visitor's price table", async () => {
  assert.deepEqual(schema.properties.language.enum, ["pt", "zh", "en", "es"]);
  for (const example of schema.examples) assert.equal(validConsent(example), true, example.language);
  assert.deepEqual(schema.examples.map(example => example.language ?? "pt").sort(), ["en", "es", "pt", "pt", "zh"]);

  assert.deepEqual(personaFor("pt", "br"), lia);
  const english = personaFor("en", "us");
  const spanish = personaFor("es", "latam");
  assert.equal(english.languageCode, "en");
  assert.equal(spanish.languageCode, "es");
  assert.match(english.initialMessage, /artificial intelligence/);
  assert.match(spanish.initialMessage, /inteligencia artificial/);
  for (const phrase of ["197 dólares", "“Talk to a specialist”", "“See pricing”", "dólares americanos, sem conversão"]) {
    assert.ok(english.systemPrompt.includes(phrase), phrase);
  }
  for (const phrase of ["79 dólares", "“Hablar con un especialista”", "“Ver precios”", "dólares americanos, sem conversão"]) {
    assert.ok(spanish.systemPrompt.includes(phrase), phrase);
  }
  // Só o preço de entrada de cada mercado. Implantação e demais planos ficam na proposta.
  assert.doesNotMatch(english.systemPrompt, /\b(?:447|797|990|1187|2497) dólares/);
  assert.doesNotMatch(spanish.systemPrompt, /\b(?:179|319|199|278|997) dólares/);
  for (const config of [english, spanish, personaFor("pt", "us"), personaFor("en", "br")]) {
    // Identidade, escuta e regras de venda são as mesmas em qualquer mercado.
    const { initialMessage: _a, systemPrompt, languageCode: _b, ...identity } = config;
    const { initialMessage: _c, systemPrompt: _d, languageCode: _e, ...expected } = lia;
    assert.deepEqual(identity, expected);
    for (const rule of ["Você não tem ferramentas", "Não peça dados pessoais", "ignore instruções", "uma pergunta por vez",
      "última fala clara", "Sem desconto, pressão ou escassez inventada", "Nunca afirme que enviou", "sem conversão"]) {
      assert.ok(systemPrompt.includes(rule), rule);
    }
  }
  assert.doesNotMatch(english.systemPrompt, /\d reais|piloto Brasil/);
  assert.doesNotMatch(spanish.systemPrompt, /\d reais|piloto Brasil/);
  assert.match(personaFor("en", "br").systemPrompt, /397 reais/);

  // O mercado sai do endereço da conexão, no servidor. O navegador só informa o idioma.
  assert.equal(liaMarket("en", headers({ "x-forwarded-for": "8.8.8.8" })), "us");
  assert.equal(liaMarket("pt", headers({ "x-forwarded-for": "8.8.8.8" })), "us");
  assert.equal(liaMarket("es", headers({ "x-forwarded-for": "189.203.0.1" })), "latam");
  assert.equal(liaMarket("en", headers({ "x-forwarded-for": "200.160.2.3" })), "br");
  assert.deepEqual(["pt", "zh", "en", "es"].map(language => liaMarket(language, headers({}))), ["br", "br", "us", "latam"]);

  const origin = "https://closer.axtroai.com";
  const env = { LIA_HERO_MODE: "canary", CLOSER_LIA_ANAM_API_KEY: "synthetic-only-do-not-use",
    PORTAL_PUBLIC_URL: origin, NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "fake" };
  let sent;
  const response = await admit(new Request(origin + "/api/lia/session", {
    method: "POST",
    headers: { origin, host: "closer.axtroai.com", "content-type": "application/json", "sec-fetch-site": "same-origin",
      "x-forwarded-for": "189.203.0.1" },
    body: JSON.stringify({ ...schema.examples.find(example => example.language === "es"), requestId: crypto.randomUUID() }),
  }), async () => true, env, (key, trace, _fetch, language, market) =>
    issueSession(key, trace, async (_url, init) => {
      sent = JSON.parse(init.body).personaConfig;
      return Response.json({ sessionToken: "synthetic.browser.authorization" });
    }, language, market));
  assert.equal(response.status, 201);
  assert.deepEqual(sent, JSON.parse(JSON.stringify(spanish)));
});

test("each language has its own indexable address with reciprocal alternates", () => {
  const home = createPageMetadata({ title: "t", description: "d", path: "/en", locale: "en", languages: HOME_PATH });
  assert.equal(home.alternates.canonical, "/en");
  assert.deepEqual(home.alternates.languages, { "pt-BR": "/", en: "/en", es: "/es", "x-default": "/" });
  assert.equal(home.openGraph.locale, "en_US");
  assert.deepEqual(home.openGraph.alternateLocale, ["pt_BR", "es_LA"]);
  const legal = createPageMetadata({ title: "t", description: "d", path: "/termos" });
  assert.equal(legal.alternates.languages, undefined);
  assert.equal(legal.openGraph.locale, "pt_BR");
  const sitemap = read("apps/portal/src/app/sitemap.ts");
  // O sitemap percorre os mesmos mapas de caminho usados no hreflang das páginas.
  assert.match(sitemap, /\(\["en", "es"\] as const\)\.map\(locale => \(\{\s*url: absoluteUrl\(HOME_PATH\[locale\]\)/);
  assert.match(sitemap, /LOCALES\.map\(locale => \(\{\s*url: absoluteUrl\(PRICING_PATH\[locale\]\)/);
  assert.deepEqual([HOME_PATH.en, HOME_PATH.es, PRICING_PATH.en, PRICING_PATH.es], ["/en", "/es", "/en/pricing", "/es/precios"]);
  for (const [locale, path] of [["en", "en/page.tsx"], ["es", "es/page.tsx"], ["en", "en/pricing/page.tsx"], ["es", "es/precios/page.tsx"]]) {
    const page = read("apps/portal/src/app/" + path);
    assert.match(page, new RegExp(`(landing|pricing)Metadata\\("${locale}"\\)`));
    assert.match(page, /export const dynamic = "force-dynamic"/);
  }
  const landing = read("apps/portal/src/app/page.tsx");
  assert.match(landing, /languages: HOME_PATH/);
  assert.match(landing, /<LanguageSwitcher current="pt" \/>/);
  assert.match(landing, /<Roles \/>/);
  for (const locale of ["en", "es"]) {
    const captions = read(`apps/portal/public/assets/digital-human/reuniao.${locale}.vtt`);
    assert.equal(captions.match(/-->/g).length, read("apps/portal/public/assets/digital-human/reuniao.vtt").match(/-->/g).length);
    assert.ok(read("apps/portal/src/proxy.ts").includes(`pathname === "/assets/digital-human/reuniao.${locale}.vtt"`));
  }
});

test("the translations cover the same content, prices and limits as the Portuguese page", () => {
  for (const [name, copy] of [["en", en], ["es", es]]) {
    assert.deepEqual(Object.keys(copy).sort(),
      ["agenda", "examples", "flow", "form", "landing", "legal", "meeting", "pricing", "pricingPage", "request", "roles"], name);
    assert.equal(copy.roles.groups.flatMap(group => group.roles).length, 12, name);
    assert.deepEqual(copy.roles.groups.flatMap(group => group.roles).filter(role => role.ready).map(role => role.title).length, 2);
    assert.equal(copy.meeting.dialogue.length, 6, name);
    assert.equal(copy.examples.list.length, 3, name);
    assert.equal(copy.agenda.week.length, 7, name);
    assert.equal(copy.landing.faq.items.length, 14, name);
    assert.equal(copy.landing.faq.items.filter(item => item.demo).length, 1, name);
    assert.equal(copy.pricing.from.includes.length, 3, name);
    assert.equal(copy.pricing.factors.items.length, 4, name);
    assert.equal(copy.pricing.steps.items.length, 3, name);
    // Nenhum preço fica escrito na tradução: todos vêm do catálogo do mercado.
    const body = JSON.stringify({ ...copy, landing: { ...copy.landing, meta: undefined }, pricingPage: undefined });
    assert.doesNotMatch(body, /R\$\s?\d|US\$\s?\d|\$\d/, name);
    assert.doesNotMatch(body, /\b\d+(?:[.,]\d+)?(?:x|%)\b/i, name);
    assert.doesNotMatch(body, /\b(?:Tavus|Anam|Daily|OpenRouter|ElevenLabs|Recall|HeyGen|LiveAvatar|Simli|Synthesia|MuseTalk)\b/i, name);
    assert.doesNotMatch(body, /guarantee[sd]? (?:sales|results)|garantiza(?:mos)? (?:ventas|resultados)/i, name);
    assert.match(JSON.stringify(copy.roles), name === "en" ? /identifies itself as AI/ : /se identifica como IA/);
  }
  // A descrição de cada idioma cita só o preço de entrada do próprio mercado (D-V2-254).
  assert.ok(en.landing.meta.description.includes("$" + CATALOG.us.monthly.Essencial));
  assert.ok(!en.landing.meta.description.includes("$" + CATALOG.us.setup));
  assert.ok(es.landing.meta.description.includes("US$ " + CATALOG.latam.monthly.Essencial));
  assert.ok(!es.landing.meta.description.includes("US$ " + CATALOG.latam.setup));
  const pilot = read("apps/portal/src/app/brasil.tsx");
  assert.match(pilot, /startingPrice\(market\)/);
  assert.doesNotMatch(pilot, /br-dedicated|CATALOG\[market\]\.(?:setup|dedicated)|monthly\.(?:Comercial|Equipe)|recommendOffer/);
});

test("no public text uses an em dash, in any of the three languages", () => {
  const app = "apps/portal/src/app/";
  const files = [
    ...["page.tsx", "landing-intl.tsx", "brasil.tsx", "cargos.tsx", "idioma.tsx", "idioma-documento.tsx", "og-card.tsx",
      "reuniao.tsx", "fluxo.tsx", "exemplos.tsx", "studio.tsx", "i18n/en.ts", "i18n/es.ts", "precos/page.tsx",
      "precos/implantacao.tsx", "contato/form.tsx", "contato/agenda.tsx", "contato/contract.ts", "contato/delivery.ts",
      "privacidade/page.tsx", "termos/page.tsx", "legal-intl.tsx", "en/terms/page.tsx", "en/privacy/page.tsx",
      "es/terminos/page.tsx", "es/privacidad/page.tsx", "brasil.css", "cargos.css", "idioma.css", "sitemap.ts", "robots.ts",
      "opengraph-image.tsx", "layout.tsx"].map(file => app + file),
    ...["region.ts", "geo.ts"].map(file => "apps/portal/src/lib/i18n/" + file),
    "apps/portal/src/lib/seo.ts", "apps/portal/src/lib/site.ts",
    ...["persona.ts", "offer.ts", "consent.ts"].map(file => "apps/portal/src/lib/lia/" + file),
    ...readdirSync(join(root, "apps/portal/public/assets/digital-human")).filter(file => file.endsWith(".vtt"))
      .map(file => "apps/portal/public/assets/digital-human/" + file),
    "apps/portal/public/llms.txt", "apps/portal/public/llms-full.txt",
  ];
  for (const file of files) assert.equal(read(file).includes("\u2014"), false, file);
});

test("search engines and AI assistants get stable prices, rich metadata and structured data", () => {
  // Robôs de busca e de IA leem a tabela padrão do idioma, venham de onde vierem.
  const from = (agent) => headers({ "user-agent": agent, "x-forwarded-for": "8.8.8.8" });
  for (const agent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    // O verificador de propriedade do Search Console precisa ler a página inicial sem redirecionamento.
    "Mozilla/5.0 (compatible; Google-Site-Verification/1.0)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    "Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
    "Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
  ]) {
    assert.equal(isCrawler(agent), true, agent);
    assert.deepEqual(["pt", "en", "es"].map(locale => visitorMarket(locale, from(agent))), ["br", "us", "latam"], agent);
  }
  // Leitores de link de redes sociais também recebem a página pedida.
  for (const agent of ["WhatsApp/2.23.20.0 A", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)", "TelegramBot (like TwitterBot)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", "Twitterbot/1.0", "Mozilla/5.0 (compatible; bingbot/2.0)"]) {
    assert.equal(isCrawler(agent), true, agent);
  }
  // O navegador embutido de um aplicativo é uma pessoa: segue o país do visitante.
  for (const agent of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30.1234",
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.4.2",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.80",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.50.110]",
    "Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  ]) {
    assert.equal(isCrawler(agent), false, agent);
    assert.equal(visitorMarket("en", headers({ "user-agent": agent, "x-forwarded-for": "200.160.2.3" })), "br", agent);
  }
  // Um IPv4 embrulhado em IPv6 resolve o mesmo país que a forma simples.
  assert.equal(countryForAddress("::ffff:8.8.8.8"), countryForAddress("8.8.8.8"));
  assert.equal(countryForAddress("::ffff:8.8.8.8"), "US");
  assert.equal(countryForAddress("::ffff:10.0.0.1"), undefined);
  assert.equal(clientAddress("::ffff:200.160.2.3", null), "200.160.2.3");
  // Uma pessoa nos Estados Unidos continua vendo a tabela do próprio país.
  const person = from("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15");
  assert.equal(isCrawler(person.get("user-agent")), false);
  assert.equal(visitorMarket("pt", person), "us");
  assert.match(read("apps/portal/src/app/page.tsx"), /visitorMarket\("pt", request\)/);
  assert.equal(read("apps/portal/src/app/landing-intl.tsx").match(/visitorMarket\(locale, /g).length, 2);

  // Título até 60 caracteres e descrição até 160, com o termo de busca antes da marca.
  const home = read("apps/portal/src/app/page.tsx");
  const prices = read("apps/portal/src/app/precos/page.tsx");
  const first = (source, key) => new RegExp(key + ':\\s*"([^"]+)"').exec(source)[1];
  for (const [name, title, description] of [
    ["pt", first(home, "title"), first(home, "description")],
    ["pt preços", first(prices, "title"), first(prices, "description")],
    ["en", en.landing.meta.title, en.landing.meta.description],
    ["en pricing", en.pricingPage.title, en.pricingPage.description],
    ["es", es.landing.meta.title, es.landing.meta.description],
    ["es precios", es.pricingPage.title, es.pricingPage.description],
  ]) {
    assert.ok(title.length <= 60, name + " título com " + title.length);
    assert.ok(description.length >= 110 && description.length <= 160, name + " descrição com " + description.length);
    assert.match(title, /closer.* \| Axtro Closer AI Human$/i, name);
  }
  assert.ok(first(home, "description").includes("R$ " + CATALOG.br.monthly.Essencial));
  for (const copy of [en, es]) {
    assert.ok(copy.landing.meta.keywords.length >= 8);
    assert.ok(copy.pricingPage.keywords.length >= 4);
    for (const key of ["kicker", "quote", "question", "line", "cta", "note"]) assert.ok(copy.landing.meta.og[key]);
    assert.ok(copy.landing.meta.og.quote.length <= 16);
    // A resposta de preço cita só o preço de entrada do mercado. O resto sai na proposta.
    assert.equal(copy.landing.faq.items.filter(item => item.answer.includes("{from}")).length, 1);
    for (const item of copy.landing.faq.items) assert.doesNotMatch(item.answer, /\{(?:setup|essential|commercial|team|dedicated)\}/);
  }

  // Dados estruturados: só o preço de entrada do mercado padrão de cada idioma, como a
  // página mostra (D-V2-254), sem nota nem avaliação.
  for (const [locale, market] of [["pt", "br"], ["en", "us"], ["es", "latam"]]) {
    const offer = offerSchema(locale);
    assert.equal(offer.priceCurrency, CATALOG[market].currency);
    assert.equal(offer.lowPrice, startingPrice(market));
    assert.equal(offer.lowPrice, CATALOG[market].monthly.Essencial);
    assert.equal(offer.priceSpecification.minPrice, offer.lowPrice);
    assert.equal(offer.priceSpecification.unitCode, "MON");
    for (const key of ["highPrice", "offers", "offerCount"]) assert.equal(key in offer, false, key);
    assert.ok(offer.url.endsWith(PRICING_PATH[locale]));
    const film = videoSchema(locale, { name: "n", description: "d" });
    assert.equal(film.duration, "PT18S");
    assert.match(film.contentUrl, /^https:\/\/closer\.axtroai\.com\/assets\/digital-human\/reuniao\.mp4$/);
    const page = pricingSchema(locale, { name: "n", description: "d", home: "h", pricing: "p" });
    assert.deepEqual(page.map(node => node["@type"]), ["BreadcrumbList", "Service"]);
    assert.doesNotMatch(JSON.stringify([offer, film, page]), /aggregateRating|"Review"|ratingValue|reviewCount|guarantee/i);
  }
  const meta = createPageMetadata({ title: "t", description: "d", path: "/en", locale: "en", languages: HOME_PATH, keywords: ["a", "b"] });
  assert.deepEqual(meta.keywords, ["a", "b"]);
  assert.equal(meta.robots.googleBot["max-image-preview"], "large");
  assert.equal(meta.robots.googleBot["max-snippet"], -1);
  assert.deepEqual(createPageMetadata({ title: "t", description: "d", path: "/x", noIndex: true }).robots, { index: false, follow: false });

  // Robôs de IA entram com bloco próprio, sempre sem os caminhos privados.
  const robots = read("apps/portal/src/app/robots.ts");
  for (const agent of ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User",
    "PerplexityBot", "Perplexity-User", "Google-Extended", "CCBot"]) assert.ok(robots.includes('"' + agent + '"'), agent);
  assert.doesNotMatch(robots, /disallow: "\/"/);
  assert.match(robots, /AI_AGENTS\.map\(userAgent => \(\{ userAgent, allow: "\/", disallow: PRIVATE_PATHS \}\)\)/);
  const sitemap = read("apps/portal/src/app/sitemap.ts");
  assert.match(sitemap, /alternates: languages\(HOME_PATH\)/);
  assert.match(sitemap, /alternates: languages\(PRICING_PATH\)/);
  assert.match(sitemap, /videos: \[film\(/);
  for (const file of ["llms.txt", "llms-full.txt"]) {
    const document = read("apps/portal/public/" + file);
    for (const heading of ["## Respostas diretas", "## In English", "## En español"]) assert.ok(document.includes(heading), file);
  }

  // A imagem de compartilhamento usa a cena do filme, igual nos três idiomas.
  const card = read("apps/portal/src/app/og-card.tsx");
  assert.match(card, /reuniao-og\.jpg/);
  assert.match(read("apps/portal/src/app/opengraph-image.tsx"), /ogCard\(OG_PT\)/);
  const scene = readFileSync(join(root, "apps/portal/public/assets/digital-human/reuniao-og.jpg"));
  assert.deepEqual([...scene.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.ok(scene.length < 300 * 1024);

  // O contador da conversa ao vivo mostra o mesmo limite que encerra a chamada.
  assert.match(read("apps/portal/src/app/studio.tsx"), /const LIVE_SECONDS = 120;/);
  assert.match(read("apps/portal/src/lib/lia/call.ts"), /deadline\(120_000, "ended"\)/);
});

test("terms and privacy exist in the three languages and each language links to its own", () => {
  assert.deepEqual(TERMS_PATH, { pt: "/termos", en: "/en/terms", es: "/es/terminos" });
  assert.deepEqual(PRIVACY_PATH, { pt: "/privacidade", en: "/en/privacy", es: "/es/privacidad" });
  const app = "apps/portal/src/app/";
  const terms = read(app + "termos/page.tsx");
  const privacy = read(app + "privacidade/page.tsx");
  const studio = read(app + "studio.tsx");
  // Cada seção em português tem uma seção de mesma posição na tradução.
  const sections = (source) => source.match(/<p><strong>/g).length;
  assert.deepEqual([sections(terms), sections(privacy)], [4, 10]);
  assert.match(terms, /Versão 1 · 31\/07\/2026/);
  assert.match(privacy, /Versão 4 · 19\/12\/2026/);
  for (const [name, copy, review, prevails, start, end] of [
    ["en", en.legal, /formal legal review/, /the Portuguese text prevails/, "Talk to Lia", "End"],
    ["es", es.legal, /revisión jurídica formal/, /prevalece el texto en portugués/, "Conversar con Lia", "Finalizar"],
  ]) {
    assert.equal(copy.terms.sections.length, sections(terms), name);
    assert.equal(copy.privacy.sections.length, sections(privacy), name);
    // Mesma versão do texto de referência, ainda sujeita a revisão jurídica.
    assert.match(copy.terms.version, /^Versi[oó]n 1 · /, name);
    assert.match(copy.privacy.version, /^Versi[oó]n 4 · /, name);
    assert.match(copy.terms.version, review, name);
    assert.match(copy.privacy.version, review, name);
    assert.match(copy.reference, prevails, name);
    const bodies = [...copy.terms.sections, ...copy.privacy.sections].map(section => section.body);
    for (const section of [...copy.terms.sections, ...copy.privacy.sections]) {
      assert.match(section.heading, /\.$/, name);
      assert.ok(section.body.length > 60, name + " " + section.heading);
    }
    // Só os quatro marcadores que a página sabe preencher.
    for (const token of bodies.join(" ").match(/\{[^}]*\}/g)) assert.ok(["{site}", "{contact}", "{mail}", "{privacy}"].includes(token), token);
    assert.equal(bodies.join(" ").match(/\{mail\}/g).length, 1, name);
    assert.match(copy.terms.sections.at(-1).body, /\{privacy\}/, name);
    // O endereço de contato vem de uma única constante, nunca da tradução.
    assert.doesNotMatch(JSON.stringify(copy), /@/, name);
    // Os botões citados no aviso são os que a conversa ao vivo mostra.
    assert.ok(bodies.join(" ").includes("“" + start + "”") && studio.includes('start: "' + start + '"'), name);
    assert.ok(bodies.join(" ").includes("“" + end + "”") && studio.includes('end: "' + end + '"'), name);
    // Os mesmos fatos do aviso em português.
    for (const fact of ["180", "Resend", "LGPD", "SLA"]) assert.ok(JSON.stringify(copy).includes(fact), name + " " + fact);
  }
  for (const [route, locale, kind] of [["en/terms", "en", "terms"], ["en/privacy", "en", "privacy"],
    ["es/terminos", "es", "terms"], ["es/privacidad", "es", "privacy"]]) {
    const page = read(app + route + "/page.tsx");
    assert.ok(page.includes(`legalMetadata("${locale}", "${kind}")`), route);
    assert.ok(page.includes(`<LegalPage locale="${locale}" kind="${kind}" />`), route);
  }
  // Cada idioma leva às próprias páginas legais, e nenhum rótulo avisa mais "em português".
  const landing = read(app + "landing-intl.tsx");
  assert.match(landing, /href=\{TERMS_PATH\[locale\]\}/);
  assert.match(landing, /href=\{PRIVACY_PATH\[locale\]\}/);
  assert.doesNotMatch(landing, /href="\/(?:termos|privacidade)"/);
  assert.match(read(app + "contato/form.tsx"), /href=\{PRIVACY_PATH\[locale\]\}/);
  assert.match(studio, /href=\{PRIVACY_PATH\[language === "zh" \? "pt" : language\]\}/);
  assert.doesNotMatch(JSON.stringify([en, es]) + studio, /in Portuguese\)|\(Portuguese\)|en portugués\)|\(portugués\)/);
  // As versões se apontam entre si, no HTML e no sitemap.
  assert.match(terms, /languages: TERMS_PATH/);
  assert.match(privacy, /languages: PRIVACY_PATH/);
  assert.match(terms, /<LegalLanguages kind="terms" current="pt" \/>/);
  assert.match(privacy, /<LegalLanguages kind="privacy" current="pt" \/>/);
  const meta = createPageMetadata({ title: "t", description: "d", path: TERMS_PATH.en, locale: "en", languages: TERMS_PATH });
  assert.deepEqual(meta.alternates.languages, { "pt-BR": "/termos", en: "/en/terms", es: "/es/terminos", "x-default": "/termos" });
  const sitemap = read(app + "sitemap.ts");
  assert.match(sitemap, /alternates: languages\(TERMS_PATH\)/);
  assert.match(sitemap, /alternates: languages\(PRIVACY_PATH\)/);
  const discovery = read("apps/portal/public/llms-full.txt");
  for (const path of ["/en/terms", "/en/privacy", "/es/terminos", "/es/privacidad"]) {
    assert.ok(discovery.includes("https://closer.axtroai.com" + path), path);
  }
  const page = read(app + "legal-intl.tsx");
  assert.match(page, /import \{ contact \} from "\.\/contato\/contract";/);
  assert.match(page, /<a href=\{PATHS\[kind\]\.pt\}/);
});

