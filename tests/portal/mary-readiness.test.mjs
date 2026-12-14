import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source=readFileSync(new URL("../../apps/portal/src/app/api/closers/billion/mary-ready/route.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const command="10000000-0000-4000-8000-00000000fa01";
async function probe(reply, overrides={}, limited=false) {
  const env={MARY_PILOT_ENABLED:"true",PORTAL_RUNTIME_BRIDGE_ENABLED:"true",MARY_PILOT_TENANT_ID:"private-t",
    MARY_PILOT_AGENT_ID:"private-a",MARY_PILOT_PERSONA_ID:"private-p",MARY_PILOT_COMMAND_ID:command,
    PORTAL_PUBLIC_URL:"https://closer.axtroai.com",OPENROUTER_API_KEY:"fake",TAVUS_API_KEY:"fake",...overrides};
  const calls=[];
  const mocks={
    "@/lib/paid-effects":{paidEffectIntentKey:()=>"fixture-intent"},
    "@/lib/ai-budget/reservations":{configuredOpenRouterGenerationModel:()=>{if(env.bad) throw Error("private");}},
    "@/lib/rate-limit":{isRateLimited:()=>limited},
    "@/lib/supabase/service":{createServiceRoleClient:()=>({rpc(name,args){
      calls.push([name,{...args}]);
      return {abortSignal(signal){assert.ok(signal instanceof AbortSignal);if(!reply) throw Error("private");return name==="portal_mary_used_mode_service"?{data:env.used,error:null}:reply;}};
    }})},
  };
  const exports={};
  new vm.Script(compiled).runInNewContext({exports,require:name=>mocks[name],process:{env},Response,AbortSignal});
  assert.equal(exports.GET,undefined);
  const res=await exports.HEAD(new Request("https://example.invalid/?tenant=attacker",{headers:{cookie:"foreign"}}));
  assert.equal(await res.text(),"");
  assert.ok(!JSON.stringify([...res.headers]).includes("private-t"));
  assert.match(res.headers.get("cache-control"),/no-store/);
  return {calls,res};
}
test("room availability is a versioned HEAD signal with no tenant input or media dispatch",async()=>{
  const {calls,res}=await probe({data:true,error:null});
  assert.deepEqual(calls,[["portal_mary_generation_ready_service",{p_tenant_id:"private-t",p_agent_id:"private-a"}]]);
  assert.equal(res.status,204);
  assert.equal(res.headers.get("x-mary-room"),"billion-v1");
  for (const input of [null,{}, {data:true,error:{}},{data:"true",error:null},{data:false,error:null}]) {
    const {res}=await probe(input);
    assert.equal(res.status,503);
    assert.equal(res.headers.has("x-mary-room"),false);
  }
});
test("unsupported, disabled and rate limited checks fail before service access",async()=>{
  for (const drift of [{bad:true},{PORTAL_FAKE_PROVIDERS:"1"},{MARY_PILOT_ENABLED:"false"},
    {MARY_VIDEO_AGENT_ID:"private-a"},{MARY_PILOT_COMMAND_ID:"bad"},{MARY_PILOT_RECONCILED_COMMAND_ID:command},
    {TAVUS_API_KEY:""},{OPENROUTER_API_KEY:""},null]) {
    const {calls,res}=await probe({data:true,error:null},drift??{},drift===null);
    assert.equal(res.status,503);
    assert.deepEqual(calls,[]);
  }
});

test("guided readiness binds exact intent and allows only recovery after consumption",async()=>{
  const env={MARY_GUIDED_LOOKUP_HASH:"a".repeat(64),bad:true,OPENROUTER_API_KEY:""};
  const {calls,res}=await probe({data:true,error:null},env);
  assert.equal(res.status,204);
  assert.deepEqual(calls,[["portal_mary_guided_ready_service",{p_tenant_id:"private-t",p_agent_id:"private-a",p_idempotency_key:"fixture-intent",p_persona_id:"private-p",p_lookup_hash:env.MARY_GUIDED_LOOKUP_HASH}]]);
  for (const used of [null,"generation","guided"]) {
    const {res}=await probe({data:false,error:null},{...env,used});
    assert.equal(res.status,used==="guided"?204:503);
  }
});

test("native readiness keeps termination available, but never accepts a partial configuration", async()=>{
  const env={MARY_GUIDED_LOOKUP_HASH:"a".repeat(64),MARY_NATIVE_PAL_ID:"p11111111111",
    MARY_NATIVE_COMMAND_ID:"10000000-0000-4000-8000-00000000fa02",OPENROUTER_API_KEY:"",bad:true};
  for(const data of ["ready","used",true,null,"guided"]) {
    const {calls,res}=await probe({data,error:null},env);
    assert.equal(res.status,["ready","used"].includes(data)?204:503);
    assert.deepEqual(calls,[["portal_mary_native_status_service",{p_tenant_id:"private-t",p_agent_id:"private-a",
      p_idempotency_key:"fixture-intent",p_pal_id:env.MARY_NATIVE_PAL_ID}]]);
  }
  for(const override of [{MARY_NATIVE_COMMAND_ID:command},{MARY_NATIVE_COMMAND_ID:undefined},{MARY_NATIVE_PAL_ID:""}]){
    const {res,calls}=await probe({data:"ready",error:null},{...env,...override});
    assert.equal(res.status,503);
    assert.deepEqual(calls,[]);
  }
});
