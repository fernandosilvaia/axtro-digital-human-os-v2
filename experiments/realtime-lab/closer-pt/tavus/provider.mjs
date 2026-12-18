import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";
import { createTavusVideoConversationPort } from "../../../../packages/provider-tavus/dist/index.js";
import schema from "./pal.schema.json" with { type: "json" };

export const profile = schema.const;
const root = new URL("../../../../", import.meta.url);
const palFile = new URL("artifacts/local/closer-pt/.lia-tavus-pal", root);
const base = "https://tavusapi.com/v2";
const validId = id => typeof id === "string" && /^p[a-z0-9]{5,63}$/.test(id);

export function localKey() {
  const key = process.env.TAVUS_API_KEY || parseEnv(readFileSync(new URL("apps/portal/.env.local", root), "utf8")).TAVUS_API_KEY;
  if (!key?.trim()) throw new Error("Credencial indisponível.");
  return key.trim();
}

function empty(value) {
  return value == null || value === "" || (Array.isArray(value) && !value.length);
}

export function safeProfile(p, id) {
  if (!validId(id) || p?.pal_id !== id || p.pal_name !== profile.pal_name ||
      p.default_face_id !== profile.default_face_id || p.pipeline_mode !== "full" ||
      p.system_prompt !== profile.system_prompt || p.disclosure_type !== "always" ||
      p.verbal_disclosure !== profile.verbal_disclosure || p.visual_disclosure !== profile.visual_disclosure ||
      p.layers?.perception?.perception_model !== "off" ||
      !Array.isArray(p.languages) || p.languages.length !== 1 || p.languages[0] !== "pt") return false;
  const check = value => !value || typeof value !== "object" || Object.entries(value).every(([name, item]) =>
    /^(?:callback_url|api_key|external_api_key|webhook_url|base_url|llm_url|document_ids|document_tags|memory_stores|objectives_id|mcp_servers|.*tools|.*tool_ids)$/.test(name) ? empty(item) : check(item));
  return check(p);
}

async function palRequest(key, id, request) {
  if (!key || (id !== null && !validId(id))) throw new Error("Perfil inválido");
  const res = await request(base + "/pals" + (id ? "/" + id : ""), {
    method: id ? "GET" : "POST", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(10000),
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: id ? undefined : JSON.stringify(profile),
  });
  if (!res.ok) throw new Error("Tavus HTTP " + res.status);
  return res.json();
}

export async function verify(key, id, request = fetch) {
  if (!validId(id) || !safeProfile(await palRequest(key, id, request), id)) {
    throw new Error("Revisar configuração do perfil.");
  }
}

export function readId() {
  const id = readFileSync(palFile, "utf8").trim();
  if (!validId(id)) throw new Error("Perfil pendente.");
  return id;
}

export async function prepare(key) {
  if (!existsSync(palFile)) {
    // Reserve before POST. A lost response cannot safely be retried.
    writeFileSync(palFile, "pending", {flag:"wx",mode:0o600});
    const { pal_id } = await palRequest(key, null, fetch);
    if (!validId(pal_id)) throw new Error("Sem recibo do perfil.");
    writeFileSync(palFile, pal_id, {mode:0o600});
  }
  const id = readId();
  await verify(key, id);
  return id;
}

export function tavus(key, id, request = fetch) {
  const port = createTavusVideoConversationPort({
    apiKey: key, timeoutMs: 12000,
    fetchImplementation(url, init) {
      if (url === base + "/conversations") {
        const body = JSON.parse(init.body);
        // Allow the browser's 45 s connection deadline to close a stalled join first.
        Object.assign(body.properties, {participant_absent_timeout:60, participant_left_timeout:10,
          enable_recording:false, enable_closed_captions:false});
        init = {...init, body: JSON.stringify(body)};
      }
      return request(url, init);
    },
  });
  return {
    async start(cancelled=()=>false) {
      await verify(key, id, request);
      if (cancelled()) return null;
      const session=await port.createConversation({
        privateRoom:true, personaId:id, replicaId:profile.default_face_id,
        conversationName:"Lia | Ensaio privado PT-BR", languages:["pt"],
        maxCallDurationSeconds:120, greeting:"Me conta, o que você vende e onde a conversa costuma travar?",
      });
      // Never use an echoed key as a path component, even during cleanup.
      if (session.conversationId.includes(key)) throw new Error("Identificador indisponível.");
      if (session.meetingToken?.includes(key) || session.conversationUrl.includes(key))
        return {conversationId:session.conversationId,conversationUrl:""};
      return session;
    },
    end: conversationId => port.endConversation(conversationId),
  };
}

if (import.meta.main && process.argv[2] === "--prepare") {
  try {
    await prepare(localKey());
    console.log("Lia PT-BR verificada na conta Tavus. Nenhuma chamada criada.");
  } catch (e) {
    console.error(/^Tavus HTTP [0-9]{3}$/.test(e.message) ? e.message : "Perfil ainda não verificado. Confira a conta antes de repetir.");
    process.exitCode=1;
  }
}
