import assert from "node:assert/strict";
import test from "node:test";
import { configureMary } from "../../scripts/configure-mary-perception.mjs";
import { MARY_CAMERA_QUERIES,legacyMaryQueries } from "../../scripts/provision-tavus-brain-persona.mjs";
import { hashBrainSecret, matchesPilotVisualProof } from "../../apps/portal/src/lib/brain/secret.ts";

const credential="b".repeat(64);
const env = {
  NEXT_PUBLIC_SUPABASE_URL:"https://ovctadcrvnfpgxzplupp.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"synthetic-service",
  MARY_PILOT_ENABLED: "true",PORTAL_PUBLIC_URL: "https://closer.axtroai.com",
  MARY_PILOT_AGENT_ID:"019f6de0-0000-7000-8000-0000000a0001",MARY_PILOT_TENANT_ID:"019f6de0-0000-7000-8000-0000000b0001",
  MARY_PILOT_COMMAND_ID:"10000000-0000-4000-8000-00000000fa01", MARY_PILOT_PERSONA_ID:"p123456789ab", TAVUS_API_KEY:"synthetic-only",
};
function mock(opts={}) {
  const pal = {
    pal_id:env.MARY_PILOT_PERSONA_ID, pal_name:"Mary | Billion Insurance Group | Piloto",
    default_face_id:"r6ae5b6efc9d",pipeline_mode:"full",document_ids:[],document_tags:[],tool_ids:[],skills:{},
    layers:{llm:{model:"axtro-digital-human-os-brain",tools:[],headers:{Other:"untouched"},api_key:"masked",
      base_url:env.PORTAL_PUBLIC_URL+"/api/brain/"+env.MARY_PILOT_AGENT_ID,speculative_inference:false},
      perception:{perception_model:"raven-1",visual_awareness_queries:[],ambient_awareness_queries:legacyMaryQueries, emotion_recognition:"auto"}},
  };
  const methods=[];
  const fetch=async(url,init)=>{
    if (url === env.NEXT_PUBLIC_SUPABASE_URL+"/rest/v1/rpc/portal_resolve_agent_brain_config_service") {
      methods.push("verify");
      assert.equal(init.redirect,"error");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.apikey,env.SUPABASE_SERVICE_ROLE_KEY);
      assert.deepEqual(JSON.parse(init.body),{p_secret_hash:hashBrainSecret(credential)});
      if (opts.http) return new Response("internal",{status:503});
      return Response.json({found:true,tenant_id:env.MARY_PILOT_TENANT_ID,agent_id:env.MARY_PILOT_AGENT_ID,
        agent_name:"Mary",...opts.lookup});
    }
    assert.equal(url,"https://tavusapi.com/v2/pals/"+env.MARY_PILOT_PERSONA_ID);
    assert.equal(init.redirect,"error");
    methods.push(init.method);
    if (init.method==="GET") return Response.json(pal);
    assert.equal(init.method,"PATCH");
    assert.equal(init.body.includes(env.SUPABASE_SERVICE_ROLE_KEY),false);
    const patch = JSON.parse(init.body);
    assert.deepEqual(patch.filter(op=>op.op==="test").map(op=>op.path),
      ["/pal_name","/layers/llm/base_url","/layers/llm/model"]);
    const apiKey = patch.find(op=>op.path==="/layers/llm/api_key");
    if (patch.some(op=>op.path.startsWith("/layers/llm/headers"))) {
      assert.deepEqual(apiKey,{op:"replace",path:"/layers/llm/api_key",value:credential});
    } else assert.equal(apiKey,undefined);
    if (opts.conflict) return new Response("internal",{status:409});
    if (!opts.drift) for (const op of patch) {
      const path=op.path.slice(1).split("/");
      const field=path.pop();
      const target=path.reduce((parent,k)=>parent[k],pal);
      if (op.op==="test") {
        assert.equal(target[field],op.value);
        continue;
      }
      if (op===apiKey) continue; // masked on GET
      if (op.op==="remove") {
        assert.equal(field,"ambient_awareness_queries");
        delete target[field];
        continue;
      }
      assert.equal(op.op, Object.hasOwn(target,field)?"replace":"add");
      target[field]=op.value;
    }
    return Response.json(pal);
  };
  return {pal,methods,fetch};
}
test("inspect, sign the single attempt, patch in place, verify and skip exact replay",async()=>{
  const {pal,methods,fetch}=mock();
  const inspect=await configureMary(env,false,assert.fail,fetch);
  assert.equal(inspect.verified,false);
  assert.deepEqual(methods,["GET"]);
  let key;
  const result=await configureMary(env,true,k=>{key=k;},fetch,false,credential);
  assert.equal(result.verified,true);
  const {llm,perception}=pal.layers;
  assert.equal(llm.api_key,"masked");
  assert.equal(llm.headers.Other,"untouched");
  const proof=llm.headers["X-Mary-Visual-Proof"];
  assert.ok(matchesPilotVisualProof("Bearer "+"b".repeat(64),proof,env.MARY_PILOT_TENANT_ID,env.MARY_PILOT_AGENT_ID,env.MARY_PILOT_COMMAND_ID,key));
  for(const secret of [proof,key,credential,env.SUPABASE_SERVICE_ROLE_KEY,env.TAVUS_API_KEY]) assert.ok(!JSON.stringify(result).includes(secret));
  assert.equal(perception.emotion_recognition,"limited");
  assert.equal(perception.ambient_awareness_queries,undefined);
  assert.deepEqual(perception.visual_awareness_queries,MARY_CAMERA_QUERIES);
  assert.deepEqual(await configureMary({...env,MARY_PILOT_VISUAL_SIGNING_KEY:key},true,assert.fail,fetch),{paths:[],verified:true});
  assert.deepEqual(methods,["GET","GET","verify","PATCH","GET","GET"]);
});
test("header edits require the existing enabled Mary credential verified against the exact production project",async()=>{
  for (const opts of [{lookup:{found:false}},{lookup:{agent_name:"Other"}},{lookup:{tenant_id:"other"}},
    {lookup:{agent_id:"other"}},{http:true}]) {
    const {fetch,methods}=mock(opts);
    await assert.rejects(configureMary(env,true,assert.fail,fetch,false,credential),/brain_owner_mismatch|brain_lookup_failed/);
    assert.deepEqual(methods,["GET","verify"]);
  }
  for (const [secret,override] of [[undefined,{}],["masked",{}],[credential,{NEXT_PUBLIC_SUPABASE_URL:"https://other.invalid"}]]) {
    const {fetch,methods}=mock();
    await assert.rejects(configureMary({...env,...override},true,assert.fail,fetch,false,secret),/existing_brain_required|verification_target_invalid/);
    assert.deepEqual(methods,["GET"]);
  }
});
test("perception alone cannot attest a signed request, including replay",async()=>{
  const {fetch,methods}=mock();
  const configured={...env,MARY_PILOT_VISUAL_SIGNING_KEY:"c".repeat(64)};
  const initial=await configureMary(configured,true,assert.fail,fetch,true);
  assert.equal(initial.verified,false);
  assert.deepEqual(await configureMary(configured,true,assert.fail,fetch,true),{paths:[],verified:false});
  assert.deepEqual(methods,["GET","PATCH","GET","GET"]);
});
test("never overwrite foreign, custom or ambiguous profiles",async()=>{
  for (const change of [p=>p.pal_id="other", p=>p.layers.llm.base_url+="other",p=>p.layers.perception.ambient_awareness_queries=["custom"],
    p=>p.tool_ids=["mail"], p=>p.layers.llm.headers={"x-mary-visual-proof":"1","X-Mary-Visual-Proof":"2"}]) {
    const {pal,methods,fetch}=mock();
    change(pal);
    await assert.rejects(configureMary(env,true,assert.fail,fetch),/mismatch|unexpected|duplicate/);
    assert.deepEqual(methods,["GET"]);
  }
});
test("fail closed on failed save, conflict or mismatched readback without retry", async()=>{
  for (const opts of [{drift:true},{conflict:true},{error:true}]) {
    const {pal,methods,fetch}=mock(opts);
    pal.layers.llm.headers=null;
    await assert.rejects(configureMary(env,true,()=>{ if(opts.error) throw Error("write_failed"); },fetch,false,credential),/readback_mismatch|PATCH_http_409|write_failed/);
    assert.equal(methods.filter(m=>m==="PATCH").length,opts.error?0:1);
  }
});
