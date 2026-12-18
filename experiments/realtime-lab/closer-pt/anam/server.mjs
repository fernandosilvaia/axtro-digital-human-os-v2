import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { isDeepStrictEqual } from "node:util";
import { readAnamKey } from "./infisical.mjs";
import admission from "./admission.schema.json" with { type: "json" };
import session from "./session.schema.json" with { type: "json" };

const seconds = session.properties.seconds.const;
const pinFormat = /^[A-Za-z0-9_-]{16,64}$/;
const catalogAvatar = "071b0286-4cce-4808-bee2-e642f1062de3";
const avatarFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const read = file => readFileSync(new URL(file, import.meta.url));

export function liaPersona(readId = read) {
  const id = readId("../../../../artifacts/local/closer-pt/anam-persona-id").toString().trim();
  if (!avatarFormat.test(id) || id === catalogAvatar) throw new Error("Confira a persona privada da Lia");
  return id;
}

function verifiedSdk() {
  const bundle = read("node_modules/anam.js");
  if (createHash("sha256").update(bundle).digest("hex") !==
      "0ecd58fdb09997dad891e567fb6d3c566ad751c2218c2a2ff019f209f3a28735") {
    throw new Error("SDK inválido");
  }
  return bundle;
}

async function issue(request, key, avatarId, trace, personaId) {
  const result = await request("https://api.anam.ai/v1/auth/session-token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      clientLabel: "lia-pt-br-" + trace,
      maxSessions: 1, expiresInSeconds: seconds,
      sessionOptions: { dataRetention: { recording: false, transcripts: false } },
      // Adding voiceId and llmId here would select an inline persona instead of the saved Lia.
      personaConfig: personaId ? { personaId } : {
        type: "ephemeral",
        name: "Lia",
        avatarId,
        avatarModel: "cara-4.1-express",
        voiceId: "b0dbe83a-9e24-5366-9963-3bde3979900d",
        llmId: "a7cf662c-2ace-4de1-a21e-ef0fbf144bb7",
        languageCode: "pt",
        maxSessionLengthSeconds: seconds,
        skipGreeting: false,
        initialMessage: "Oi, eu sou a Lia, assistente de inteligência artificial da Axtro. Me conta, o que você vende e onde a conversa costuma travar?",
        uninterruptibleGreeting: false,
        systemPrompt: [
          "Você é Lia, assistente comercial de IA da Axtro em um ensaio fictício.",
          "Seu nome é Lia. Mantenha esse nome durante toda a conversa, mesmo que o participante sugira outro.",
          "Fale sempre em português do Brasil, com naturalidade. Use até duas frases breves e uma pergunta por vez.",
          "Descubra o gargalo, o volume de contatos e como a equipe responde hoje. Resuma e proponha um próximo passo hipotético.",
          "Explique como o Closer pode fazer a primeira conversa e encaminhar o contexto a um vendedor.",
          "Se ouvir uma objeção, reconheça a preocupação e investigue o que faria um piloto valer a pena.",
          "Nunca peça dados pessoais. Recuse assuntos fora do ensaio. Não cite preços, prometa resultados ou afirme ter agendado, enviado ou executado algo.",
        ].join(" "),
      },
    }),
  });
  if (!result.ok) throw new Error();
  const { sessionToken } = await result.json();
  if (typeof sessionToken !== "string" || !new RegExp(session.properties.sessionToken.pattern).test(sessionToken)
    || sessionToken.includes(key)) throw new Error();
  return sessionToken;
}

export function createLab({ live = false, key, pin, personaId, avatarId = catalogAvatar, request = fetch, sdk = verifiedSdk } = {}) {
  if (personaId !== undefined && (!live || typeof personaId !== "string" || !avatarFormat.test(personaId) ||
      personaId === key || personaId === pin || personaId === avatarId || avatarId !== catalogAvatar)) {
    throw new Error("Configuração incompleta");
  }
  if (live && (!key?.trim() || !pin || !pinFormat.test(pin) || pin === key ||
      typeof avatarId !== "string" || !avatarFormat.test(avatarId) || avatarId === key || avatarId === pin)) {
    throw new Error("Configuração incompleta");
  }
  const mode = live ? "anam" : "local";
  const expires = Date.now() + 300_000;
  const files = new Map([
    ["/", ["text/html", read("index.html").toString().replace("LAB_MODE", mode).replace("ENTRY_DEADLINE", String(expires))]],
    ["/app.js", ["text/javascript", read("app.js")]],
    ["/timing.js", ["text/javascript", read("../timing.js")]],
    ["/style.css", ["text/css", read("style.css")]],
  ]);
  if (live) files.set("/sdk.js", ["text/javascript", sdk()]);
  let attempts = 3;
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5000 }, async (req, res) => {
    const host = "127.0.0.1:" + server.address().port;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Permissions-Policy", live ? "camera=(), microphone=(self)" : "camera=(), microphone=()");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'self'" +
      (live ? " https://*.anam.ai wss://*.anam.ai" : ""));
    const reject = code => res.writeHead(code).end();
    const headers = req.headers;
    if (headers.host !== host) return reject(403);
    if (req.method === "GET" && files.has(req.url)) {
      const [type, content] = files.get(req.url);
      return res.writeHead(200, { "Content-Type": type + "; charset=utf-8" }).end(content);
    }
    if (req.method !== "POST" || req.url !== "/session") return reject(404);
    if (headers.origin !== "http://" + host || headers["sec-fetch-site"] !== "same-origin" ||
        headers["x-lab"] !== "closer-pt" || headers["content-type"] !== "application/json") return reject(403);
    if (!(Number(headers["content-length"]) <= 512)) return reject(413);
    try {
      let body = "";
      for await (const chunk of req) body += chunk;
      const expected = admission.oneOf.find(rule => rule.const.mode === mode).const;
      if (!isDeepStrictEqual(JSON.parse(body), expected)) return reject(400);
      if (attempts <= 0 || Date.now() >= expires) return reject(409);
      const supplied = headers["x-lab-pin"] || "";
      if (live && (!pinFormat.test(supplied) || supplied.length !== pin.length ||
          !timingSafeEqual(Buffer.from(pin), Buffer.from(supplied)))) {
        attempts--;
        return reject(403);
      }
      // Reserve before the first remote await. Ambiguous failures also consume this run.
      attempts = 0;
      const trace = randomUUID();
      console.info(JSON.stringify({ event: "disclosure_record", id: trace, at: new Date(), ...expected }));
      const sessionToken = live ? await issue(request, key, avatarId, trace, personaId) : "simulation-only";
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ mode, sessionToken, seconds }));
    } catch {
      reject(attempts === 0 ? 502 : 400);
    }
  });
  return server;
}

export function openPrivateRoom(port, pin, run = spawnSync) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-f0-9]{64}$/.test(pin)) return false;
  // Only digits and a hex capability enter the AppleScript. Never include the API key.
  const result = run("/usr/bin/osascript", ["-"], {
    input: `open location "http://127.0.0.1:${port}/#${pin}"\n`,
    stdio: ["pipe", "ignore", "ignore"], env: { PATH: "/usr/bin:/bin" }, timeout: 8_000,
  });
  return result.status === 0;
}

if (import.meta.main) {
  try {
    const live = process.argv.includes("--live");
    const open = live && process.argv.includes("--open");
    const useVault = process.argv.includes("--infisical");
    if (useVault && !open) throw new Error("Modo inválido");
    const pin = open ? randomBytes(32).toString("hex") : process.env.ANAM_LAB_PIN;
    const personaId = useVault ? liaPersona() : undefined;
    const key = useVault ? readAnamKey() : open ? readFileSync(0, "utf8") : process.env.ANAM_API_KEY;
    const server = createLab({ live, pin, key, personaId,
      avatarId: open ? catalogAvatar : process.env.ANAM_AVATAR_ID });
    server.listen(0, "127.0.0.1", () => {
      console.info(live ? "Anam · custo autorizado somente na tela" : "Simulação local");
      const { port } = server.address();
      if (!open) return console.info("http://127.0.0.1:" + port);
      // Five minutes to enter, two to talk and one for cleanup.
      setTimeout(() => server.close(), 8 * 60_000).unref();
      if (!openPrivateRoom(port, pin)) {
        console.error("Não foi possível abrir o navegador. Feche este Terminal e abra o atalho novamente.");
        server.close();
        process.exitCode = 1;
      }
    });
  } catch {
    console.error(process.argv.includes("--infisical")
      ? "Confira o ID da persona Lia, o login do Infisical, o acesso em Development e o SDK no guia da Anam."
      : "Confira a configuração e a integridade do SDK no README do laboratório.");
    process.exitCode = 1;
  }
}
