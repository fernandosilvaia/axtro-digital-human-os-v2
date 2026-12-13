// Operator-only maintenance. No rooms, no bearer rotation, no secrets on stdout.
// Read the linked portal environment through the CLI. Never persist its output.
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual as same } from "node:util";
import { pathToFileURL } from "node:url";
import { generateBrainSecret, hashBrainSecret, pilotVisualProof } from "../apps/portal/src/lib/brain/secret.ts";
import { MARY_CAMERA_QUERIES, legacyMaryQueries } from "./provision-tavus-brain-persona.mjs";

const header = "X-Mary-Visual-Proof";
const keyName = "MARY_PILOT_VISUAL_SIGNING_KEY";
const commandPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const empty = value => value === null || (Array.isArray(value) && !value.length);
const record = value => !!value && typeof value === "object" && !Array.isArray(value);

class SetupError extends Error {}
function check(ok, code) { if (!ok) throw new SetupError(code); }

export function planMaryUpdate(profile, scope, proof) {
  const llm = profile?.layers?.llm;
  const vision = profile?.layers?.perception;
  check(profile?.pal_id === scope.persona && profile.pal_name === "Mary | Billion Insurance Group | Piloto"
    && profile.default_face_id === "r6ae5b6efc9d" && profile.pipeline_mode === "full"
    && !profile.callback_url && !profile.layers?.memory, "identity_mismatch");
  check(llm?.base_url === "https://closer.axtroai.com/api/brain/" + scope.agent
    && llm.model === "axtro-digital-human-os-brain" && llm.speculative_inference === false
    && [profile.document_ids,profile.document_tags,profile.tool_ids,llm.tools].every(empty)
    && (empty(profile.skills) || same(profile.skills, {})), "brain_mismatch");
  check(vision?.perception_model === "raven-1"
    && (vision.ambient_awareness_queries === undefined || empty(vision.ambient_awareness_queries) || same(vision.ambient_awareness_queries, legacyMaryQueries))
    && (empty(vision.visual_awareness_queries) || same(vision.visual_awareness_queries, MARY_CAMERA_QUERIES))
    && [vision.visual_tools,vision.screen_tools,vision.perception_analysis_queries,vision.screen_awareness_queries]
      .every(x => x === undefined || empty(x)), "unexpected_perception");
  check(/^[a-f0-9]{64}$/.test(proof) && (llm.headers == null || record(llm.headers)), "headers_invalid");
  const keys = Object.keys(llm.headers ?? {}).filter(k => k.toLowerCase() === header.toLowerCase());
  check(keys.length <= 1 && (!keys.length || /^[A-Za-z-]+$/.test(keys[0])), "duplicate_header");
  const ops = [];
  const assign = (target, path, field, value) => {
    if (!same(target[field], value)) {
      ops.push({ op: Object.hasOwn(target,field) ? "replace" : "add", path: path + "/" + field, value });
    }
  };
  // Remove the legacy field before assigning the current one.
  if (vision.ambient_awareness_queries !== undefined && !empty(vision.ambient_awareness_queries))
    ops.push({op:"remove",path:"/layers/perception/ambient_awareness_queries"});
  assign(vision, "/layers/perception", "emotion_recognition", "limited");
  assign(vision, "/layers/perception", "visual_awareness_queries", MARY_CAMERA_QUERIES);
  if (llm.headers == null) assign(llm, "/layers/llm", "headers", { [header]: proof });
  else assign(llm.headers, "/layers/llm/headers", keys[0] ?? header, proof);
  return ops;
}

// Tavus requires the current LLM credential even for a header-only change.
// Do not substitute the masked readback or provision a new credential.
async function verifyCurrentBrain(env, scope, credential, request) {
  const origin = "https://ovctadcrvnfpgxzplupp.supabase.co";
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  check(typeof credential === "string" && /^[a-f0-9]{64}$/.test(credential), "existing_brain_required");
  check(env.NEXT_PUBLIC_SUPABASE_URL === origin && serviceKey?.trim(), "verification_target_invalid");
  const reply = await request(origin + "/rest/v1/rpc/portal_resolve_agent_brain_config_service", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(5000),
    headers:{ apikey:serviceKey, authorization:"Bearer " + serviceKey, "content-type":"application/json" },
    body:JSON.stringify({p_secret_hash:hashBrainSecret(credential)}),
  });
  check(reply.status === 200, "brain_lookup_failed");
  const match = await reply.json();
  check(match?.found === true && match.tenant_id === scope.tenant
    && match.agent_id === scope.agent && match.agent_name === "Mary", "brain_owner_mismatch");
}

export async function configureMary(env, apply, saveKey, request = fetch, perceptionOnly = false, credential) {
  const scope = {agent:env.MARY_PILOT_AGENT_ID, tenant:env.MARY_PILOT_TENANT_ID,
    command:env.MARY_PILOT_COMMAND_ID, persona:env.MARY_PILOT_PERSONA_ID};
  check(env.MARY_PILOT_ENABLED === "true" && env.PORTAL_PUBLIC_URL === "https://closer.axtroai.com"
    && idPattern.test(scope.agent) && idPattern.test(scope.tenant) && commandPattern.test(scope.command)
    && scope.command !== env.MARY_PILOT_RECONCILED_COMMAND_ID && scope.agent !== env.MARY_VIDEO_AGENT_ID
    && /^p[a-f0-9]{11}$/.test(scope.persona) && ![env.MARY_VIDEO_PERSONA_ID,"pa2dcc2d9c3e","p6f9cfb4817e"].includes(scope.persona)
    && env.TAVUS_API_KEY?.trim(), "scope_invalid");
  const key = env[keyName] ?? generateBrainSecret();
  check(/^[a-f0-9]{64}$/.test(key), "signing_key_invalid");
  const proof = pilotVisualProof(key, scope.tenant, scope.agent, scope.command);
  const call = async (method, ops) => {
    const response = await request("https://tavusapi.com/v2/pals/" + scope.persona, {
      method, redirect:"error", signal: AbortSignal.timeout(15000),
      headers: {"x-api-key":env.TAVUS_API_KEY, "Content-Type":"application/json"},
      ...(ops ? {body:JSON.stringify(ops)} : {}),
    });
    if (response.status !== 200 && !(method === "PATCH" && response.status === 304)) {
      // Only allow known diagnostic tokens. Provider bodies may echo a patch value.
      const words = await response.text().catch(()=>"");
      const codes = ["ambient_awareness_queries","visual_awareness_queries","emotion_recognition",
        "headers","api_key","perception","invalid","not allowed","not found","cannot","unsupported",
        "required","deprecated","legacy","missing","simultaneously","excluded","replace","path","remove","add","maximum",
        "llm","tts","include","must","supply","provided","encrypted","masked","when","updated","key is","invalidated","clear","set","custom"]
        .filter(code => words.toLowerCase().includes(code));
      throw new SetupError([method,"http",response.status,...codes].join("_"));
    }
    if (method === "GET") return response.json();
    await response.body?.cancel();
  };
  const original = await call("GET");
  const scoped = profile => planMaryUpdate(profile, scope, proof)
    .filter(op => !perceptionOnly || op.path.startsWith("/layers/perception/"));
  const operations = scoped(original);
  const paths = operations.map(op => op.path);
  if (!apply || operations.length === 0) return {paths, verified: !planMaryUpdate(original,scope,proof).length && Boolean(env[keyName])};
  const patch = [
    {op:"test",path:"/pal_name",value:original.pal_name},
    {op:"test",path:"/layers/llm/base_url",value:original.layers.llm.base_url},
    {op:"test",path:"/layers/llm/model",value:original.layers.llm.model},
  ];
  if (operations.some(op => op.path.startsWith("/layers/llm/"))) {
    await verifyCurrentBrain(env,scope,credential,request);
    patch.push({op:"replace",path:"/layers/llm/api_key",value:credential});
  }
  // A failure leaves the existing brain credentials untouched. Do not force a Maker conflict.
  if (!perceptionOnly && !env[keyName]) await saveKey(key);
  await call("PATCH",[...patch,...operations]);
  const result = await call("GET");
  check(!scoped(result).length, "readback_mismatch");
  return {paths,verified:!planMaryUpdate(result,scope,proof).length && Boolean(!perceptionOnly || env[keyName])};
}

async function main(){
  const [mode,project,service,environment,persona,source,...extra] = process.argv.slice(2);
  check(["--inspect","--apply","--perception-only"].includes(mode) && [project,service,environment].every(id=>commandPattern.test(id)), "invalid_arguments");
  check(!extra.length && (source === undefined || (mode === "--apply" && source === "--brain-stdin" && !process.stdin.isTTY)), "invalid_input");
  let credential;
  if (source === "--brain-stdin") {
    let raw = "";
    for await (const chunk of process.stdin) {
      check(raw.length + chunk.length <= 66, "invalid_input");
      raw += chunk.toString("utf8");
    }
    credential = raw.trimEnd();
    check(/^[a-f0-9]{64}$/.test(credential), "invalid_input");
  }
  const cli = (args,input) => execFileSync("railway",args,{input,timeout:25000,stdio:["pipe","pipe","pipe"],encoding:"utf8"});
  const read = () => JSON.parse(cli(["variables","--service",service,"--environment",environment,"--json"]));
  const env = read();
  check(env.RAILWAY_PROJECT_ID === project && env.RAILWAY_SERVICE_ID === service && env.RAILWAY_ENVIRONMENT_ID === environment
    && env.MARY_PILOT_PERSONA_ID === persona, "wrong_target");
  const result = await configureMary(env,mode!=="--inspect",async key=>{
    cli(["variable","set",keyName,"--project",project,"--service",service,"--environment",environment,"--skip-deploys","--stdin"],key);
    const saved = read();
    check(saved[keyName] === key && saved.MARY_PILOT_COMMAND_ID === env.MARY_PILOT_COMMAND_ID
      && saved.MARY_PILOT_PERSONA_ID === persona, "config_not_confirmed");
  },fetch,mode==="--perception-only",credential);
  console.log(JSON.stringify(result));
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{ console.error(error instanceof SetupError ? error.message : "setup_failed");process.exitCode=1; });
}
