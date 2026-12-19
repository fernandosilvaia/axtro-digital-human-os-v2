import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = new URL("../../", import.meta.url).pathname;
const portal = join(root, "apps", "portal");

function read(relativePath) {
  return readFileSync(join(root, relativePath), "utf8");
}

function readDefaultSiteMetadata() {
  const siteModule = pathToFileURL(join(portal, "src", "lib", "site.ts")).href;
  const program = [
    `const site = await import(${JSON.stringify(siteModule)});`,
    "const metadata = site.createPageMetadata({ title: 'Teste', description: 'Saída verificável', path: '/termos' });",
    "console.log(JSON.stringify({ siteUrl: site.SITE_URL, siteName: site.SITE_NAME, siteTagline: site.SITE_TAGLINE, absoluteUrl: site.absoluteUrl('/precos'), metadata }));",
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
    cwd: root,
    env: {},
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("public portal SEO surface keeps private routes out of indexing", () => {
  const robots = read("apps/portal/src/app/robots.ts");
  const appLayout = read("apps/portal/src/app/(app)/layout.tsx");
  const landing = read("apps/portal/src/app/page.tsx");

  for (const route of ["/dashboard", "/agentes", "/conhecimento", "/configuracoes", "/api/"]) {
    assert.match(robots, new RegExp(route.replace("/", "\\/")));
  }
  const proxy = read("apps/portal/src/proxy.ts");
  assert.match(proxy, /robots\.txt\|sitemap\.xml\|manifest\.json\|opengraph-image/);
  // Achado real 2026-07-24: llms.txt/llms-full.txt ficaram fora do matcher
  // de exclusão do middleware de auth: o smoke test HTTP pós-deploy pegou
  // um 307 para /login em vez do conteúdo público (quebra o propósito de
  // AEO). Esta asserção de source complementa o teste HTTP real em
  // apps/portal/e2e/portal.spec.ts, que é quem realmente teria pego a falha.
  assert.match(proxy, /llms\.txt\|llms-full\.txt/);
  assert.match(appLayout, /index: false/);
  assert.match(landing, /createPageMetadata/);
  assert.doesNotMatch(landing, /Raízes Finance/);
});

test("public canonical metadata resolves to the branded origin", () => {
  const output = readDefaultSiteMetadata();

  assert.equal(output.siteUrl, "https://closer.axtroai.com");
  assert.equal(output.siteName, "Axtro Closer AI Human");
  assert.equal(output.siteTagline, "Closer de IA em vídeo");
  assert.equal(output.absoluteUrl, "https://closer.axtroai.com/precos");
  assert.equal(output.metadata.alternates.canonical, "/termos");
  assert.equal(output.metadata.robots.index, true);
  assert.equal(output.metadata.openGraph.siteName, "Axtro Closer AI Human");
  assert.equal(output.metadata.openGraph.url, "https://closer.axtroai.com/termos");
  assert.equal(output.metadata.twitter.images[0], "https://closer.axtroai.com/opengraph-image");
});

test("landing positions the verified Closer AI Human experience without fabricated proof", () => {
  const landing = read("apps/portal/src/app/page.tsx");
  const liaHero = join(portal, "public", "assets", "digital-human", "lia.webp");

  assert.match(landing, /title: "Closer de IA em vídeo para vendas \| Axtro Closer AI Human"/);
  assert.ok(landing.includes('id="closer-hero-title" aria-label="“Achei caro.” E agora?"'));
  assert.match(landing, /<Studio enabled=\{enabled\}>[\s\S]+lia\.webp[\s\S]+<\/Studio>/);
  assert.match(landing, /<SalesFlow \/>/);
  const studio = read("apps/portal/src/app/studio.tsx");
  assert.match(studio, /prefers-reduced-motion: no-preference/);
  assert.match(studio, /Conversar com a Lia/);
  assert.match(studio, /autorizo o processamento da minha voz por serviços externos/);
  assert.match(studio, /Idioma automático/);
  assert.doesNotMatch(studio, /<select|Idioma da conversa/);
  assert.match(landing, /mudar de idioma durante a conversa/);
  for (const file of ["llms.txt", "llms-full.txt"]) {
    assert.match(read("apps/portal/public/" + file), /troca de idioma na mesma conversa/);
  }
  assert.match(studio, /Lia · IA da Axtro/);
  assert.doesNotMatch(studio + landing, /localhost|127\.0\.0\.1|portrait\.png|HeyGen|artifacts\/local|WebSocket|getUserMedia/i);
  assert.match(landing, /<DemoSubmitButton className="btn btn-primary btn-large">Explorar a demonstração <ArrowIcon \/><\/DemoSubmitButton>/);
  assert.match(landing, /IA sempre identificada/);
  const player = read("apps/portal/src/app/reuniao.tsx");
  assert.match(player, /Simulação gravada com IA/);
  assert.match(player, /Personagens fictícios/);
  assert.doesNotMatch(player, /getUserMedia|autoPlay|fetch\(|https?:|localStorage|WebSocket|portrait\.png/);
  assert.match(landing, /<MeetingDemo \/>[\s\S]+<SalesFlow \/>/);
  assert.match(player, /<track default kind="captions" srcLang="pt-BR"/);
  const folder = join(portal, "public", "assets", "digital-human");
  const video = readFileSync(join(folder, "reuniao.mp4"));
  assert.equal(video.subarray(4,8).toString(),"ftyp");
  assert.ok(video.indexOf("moov") > 0 && video.indexOf("moov") < video.indexOf("mdat"));
  assert.ok(video.length < 16 * 1024 * 1024);
  assert.equal(readFileSync(join(folder,"reuniao.webp")).subarray(8,12).toString(),"WEBP");
  const captions = readFileSync(join(folder, "reuniao.vtt"),"utf8");
  assert.match(captions, /^WEBVTT/);
  assert.ok(captions.split("-->").length > 5);
  const proxy = read("apps/portal/src/proxy.ts");
  for (const extension of ["mp4","vtt"]) assert.ok(proxy.includes('pathname === "/assets/digital-human/reuniao.' + extension + '"'));
  assert.doesNotMatch(proxy, /lia-\(offer/);
  assert.match(landing, /<CloserMark \/>/);
  const shapes = source => [...source.matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)].map(m => m.slice(1));
  const paths = shapes(read("apps/portal/src/app/brand.tsx"));
  assert.equal(paths.length,3);
  assert.deepEqual(paths, shapes(read("apps/portal/src/app/icon.svg")));
  assert.match(landing, /src="\/assets\/digital-human\/lia\.webp"/);
  assert.match(landing, /alt="Lia, closer de IA da Axtro"/);
  assert.equal(existsSync(liaHero), true, "A prévia local da Lia deve existir");
  assert.equal(readFileSync(liaHero).subarray(8,12).toString(), "WEBP");

  // A landing não deve simular prova social, garantia ou ganhos numéricos sem
  // fonte verificável. Números de estrutura (como 01/02/03) não entram neste
  // padrão porque não carregam uma alegação de resultado.
  assert.doesNotMatch(landing, /\b\d+(?:[.,]\d+)?(?:x|%)\b/i);
  assert.doesNotMatch(landing, /AggregateRating|"@type": "Review"|Guarantee|ratingValue|reviewCount/);
});

test("portal sitemap, legal metadata and AI discovery policy remain internally consistent", () => {
  const sitemap = read("apps/portal/src/app/sitemap.ts");
  const robots = read("apps/portal/src/app/robots.ts");
  const llms = read("apps/portal/public/llms.txt");
  const llmsFull = read("apps/portal/public/llms-full.txt");
  const landing = read("apps/portal/src/app/page.tsx");
  const pricing = read("apps/portal/src/app/precos/page.tsx");
  const privacy = read("apps/portal/src/app/privacidade/page.tsx");
  const terms = read("apps/portal/src/app/termos/page.tsx");

  assert.match(sitemap, /absoluteUrl\("\/"\)/);
  assert.match(sitemap, /absoluteUrl\(TERMS_PATH\[locale\]\)/);
  assert.match(sitemap, /absoluteUrl\(PRIVACY_PATH\[locale\]\)/);
  assert.doesNotMatch(sitemap, /dashboard|agentes|conhecimento|configuracoes|portal-production-b43e/);
  // D-V2-250: robôs de busca, de resposta e de treinamento de IA leem a
  // superfície pública. Nenhum é barrado por inteiro, e todos repetem os
  // caminhos privados no próprio bloco.
  for (const crawler of ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot", "OAI-SearchBot", "Claude-SearchBot", "Claude-User"]) {
    assert.ok(robots.includes(`"${crawler}"`), crawler);
  }
  assert.doesNotMatch(robots, /disallow: "\/"/);
  assert.match(robots, /AI_AGENTS\.map\(userAgent => \(\{ userAgent, allow: "\/", disallow: PRIVATE_PATHS \}\)\)/);
  assert.match(robots, /rules: \[/);
  for (const page of [terms, privacy]) {
    assert.match(page, /createPageMetadata/);
  }
  assert.match(terms, /path: "\/termos"/);
  assert.match(privacy, /path: "\/privacidade"/);
  assert.match(llms, /Axtro Digital Human OS/);
  assert.match(llmsFull, /O que não deve ser afirmado/);
  for (const document of [llms, llmsFull]) {
    assert.match(document, /https:\/\/closer\.axtroai\.com/);
    assert.match(document, /Treinamento de modelos/);
    assert.doesNotMatch(document, /portal-production-b43e\.up\.railway\.app/);
  }
  assert.match(pricing, /agende uma demonstração<\/a> para receber a proposta exata do seu volume/);
  assert.match(pricing, /ainda indisponíveis\. Reuniões externas exigem consentimento individual por participante/);
  // D-V2-252: a página pública mostra só a tabela aprovada. O catálogo por conversa em dólar saiu.
  assert.doesNotMatch(pricing, /br-usd|PLAN_CATALOG|PLAN_ORDER|formatUsdCents|Assinaturas em dólar|assine em Configurações|por conversa extra/);
  assert.match(pricing, /O valor do seu plano sai na proposta, na moeda do seu país, depois da demonstração/);
  // D-V2-254: o site mostra só o preço de entrada de cada país. Os demais planos, a implantação
  // e a Operação dedicada saem na proposta, depois da demonstração.
  for (const file of ["src/app/page.tsx", "src/app/landing-intl.tsx", "src/app/brasil.tsx", "src/app/precos/page.tsx",
    "src/app/precos/implantacao.tsx", "src/app/i18n/en.ts", "src/app/i18n/es.ts", "src/lib/seo.ts", "src/lib/lia/persona.ts",
    "public/llms.txt", "public/llms-full.txt"]) {
    const source = read(`apps/portal/${file}`);
    assert.doesNotMatch(source, /R\$ ?(?:897|1\.597|990|5\.000)\b|US\$ ?(?:447|797|179|319|199|990|2[.,]49[57]|997)\b|\$(?:990|447|797)\b/, file);
    assert.doesNotMatch(source, /monthly\.(?:Comercial|Equipe)|dedicated\.monthly|CATALOG\[market\]\.setup|table\.setup|\{(?:setup|commercial|team|dedicated)\}/, file);
  }
  assert.match(pricing, /O site não faz cobrança automática/);
  assert.doesNotMatch(read("apps/portal/src/app/brasil.css"), /br-usd/);
  // Nenhuma superfície pública pode prometer assinatura direta enquanto o checkout está fechado.
  for (const file of ["src/app/page.tsx", "src/app/i18n/en.ts", "src/app/i18n/es.ts", "public/llms.txt", "public/llms-full.txt", "src/lib/video-cap.ts"]) {
    assert.doesNotMatch(
      read(`apps/portal/${file}`),
      /assinaturas em dólar|self-service subscriptions|suscripciones de autoservicio|escolhe o plano depois|choose the plan later|eliges el plan después|Assine um plano/i,
      file,
    );
  }
  assert.doesNotMatch(pricing, /quando autorizada|chamadas param/);
  assert.doesNotMatch(read("apps/portal/src/app/page.tsx"), /teste [^"]*antes de assinar/i);
  assert.doesNotMatch(pricing, /reunião externa \(Zoom\/Meet\/Teams\) inclusos/);
  assert.match(privacy, /finalidade for consentida especificamente/);
  assert.match(privacy, /conversa em texto opera sem exigir nenhuma finalidade opcional/);
  assert.match(privacy, /exige consentimento\s+simultâneo a todas as finalidades opcionais/);
  assert.match(landing, /"@type": "FAQPage"/);
  assert.match(landing, /<details className="faq-item" key=\{item\.question\}>/);
  assert.doesNotMatch(landing, /AggregateRating|"@type": "Review"|Guarantee|ratingValue|reviewCount/);
});

test("manifest and share icons exist with valid image signatures", () => {
  const manifest = JSON.parse(read("apps/portal/public/manifest.json"));
  assert.equal(manifest.lang, "pt-BR");
  assert.equal(manifest.start_url, "/");
  assert.ok(manifest.icons.some((icon) => icon.src === "/icons/icon-192.png"));
  assert.ok(manifest.icons.some((icon) => icon.src === "/icons/icon-512.png"));

  for (const file of [
    "public/apple-touch-icon.png",
    "public/icons/icon-192.png",
    "public/icons/icon-512.png",
  ]) {
    const absolutePath = join(portal, file.replace(/^public\//, "public/"));
    assert.equal(existsSync(absolutePath), true, `${file} should exist`);
    const signature = readFileSync(absolutePath).subarray(0, 8);
    assert.deepEqual([...signature], [137, 80, 78, 71, 13, 10, 26, 10]);
  }
});

test("assisted implementation stays separate from billing, the live demo and avatar activation", () => {
  const home = read("apps/portal/src/app/page.tsx");
  const pricing = read("apps/portal/src/app/precos/page.tsx");
  const proposal = read("apps/portal/src/app/precos/implantacao.tsx");
  const examples = read("apps/portal/src/app/exemplos.tsx");
  assert.match(home, /href="\/precos#implantacao"/);
  assert.match(pricing, /<Brasil pricing market=\{market\} \/>/);
  assert.match(pricing, /implantação é cobrada uma única vez, à parte da mensalidade/);
  assert.doesNotMatch(pricing, /Recomendado/);
  const pilot = read("apps/portal/src/app/brasil.tsx");
  assert.match(pilot, /id="implantacao"/);
  const offer = read("apps/portal/src/lib/lia/offer.ts");
  assert.match(pilot, /import \{ CATALOG, startingPrice \} from "..\/lib\/lia\/offer"/);
  assert.match(offer, /SETUP = 990/);
  for (const [name, price, number, length] of [["Essencial",397,15,5],["Comercial",897,35,7],["Equipe",1597,70,7]]) {
    assert.ok(offer.includes(`name: "${name}", monthly: ${price}, calls: ${number}, minutes: ${length}`));
  }
  assert.match(proposal, /id="agendar"/);
  assert.match(proposal, /<ContactForm locale=\{locale\} market=\{market\} \/>/);
  assert.match(proposal, /mailto:/);
  assert.match(pilot, /O site não faz cobrança automática/);
  assert.doesNotMatch(pilot + proposal + examples, /\bfetch\(|localStorage|sessionStorage|<form|\/api\/|\/signup/);
  for (const page of [home, read("apps/portal/public/llms.txt"), read("apps/portal/public/llms-full.txt")]) {
    assert.match(page, /demonstração ao vivo da Lia depende de vagas disponíveis/);
    assert.match(page, /valida a configuração de vídeo para cada projeto/);
  }
});

test("dashboard exposes a data-backed operational next step", () => {
  const dashboard = read("apps/portal/src/app/(app)/dashboard/page.tsx");
  assert.match(dashboard, /Central da sua operação de conversa\./);
  assert.match(dashboard, /Próximo melhor passo/);
  assert.match(dashboard, /aria-valuenow=\{readinessPercent\}/);
  assert.match(dashboard, /aria-label="Prontidão operacional confirmada"/);
  assert.match(dashboard, /nextAction\.href/);
  assert.match(dashboard, /Consumo registrado hoje \(não é a fatura\)/);
});

test("video partner names stay out of visible copy while external processing remains explicit", () => {
  const names = /\b(?:Tavus|Anam|Daily|OpenRouter|ElevenLabs|Recall|HeyGen|LiveAvatar|Simli|Synthesia|MuseTalk)\b/i;
  const base = "apps/portal/src/";
  for (const path of ["app/studio.tsx", "app/page.tsx", "app/privacidade/page.tsx", "lib/closers/mary-policy.ts",
    "app/(app)/agentes/[id]/testar/video-config.tsx", "app/(app)/agentes/[id]/testar/presentation-room.tsx",
    "lib/actions/agent-video-config.ts", "lib/actions/video-conversation.ts", "lib/lia/consent.schema.json"]) {
    const source = read(base + path).split("\n").filter(line => !/^\s*(?:\/\/|\*|import )/.test(line)).join("\n");
    for (const [, copy] of source.matchAll(/"([^"\n]+)"|>([^<>{}\n]+)</g)) {
      if (copy && /\s/.test(copy)) assert.doesNotMatch(copy, names, path);
    }
    for (const [, copy] of source.matchAll(/>([^<>{}\n]+)</g)) assert.doesNotMatch(copy, names, path);
  }
  for (const path of ["public/llms.txt","public/llms-full.txt","src/app/privacidade/page.tsx","src/app/studio.tsx"]) {
    assert.doesNotMatch(read("apps/portal/" + path), names);
  }
  assert.match(read(base + "app/privacidade/page.tsx"), /serviços externos/);
});
