import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import nextConfig from "../../apps/portal/next.config.ts";
import * as frame from "../../apps/portal/src/lib/closers/mary-frame.ts";
import * as calendar from "../../apps/portal/src/lib/closers/mary-calendar.ts";

const portal = new URL("../../apps/portal/", import.meta.url);
const requirePortal = createRequire(new URL("package.json",portal));
const { MARY_FRAME_HEADER: marker, MARY_FRAME_PATH: path, MARY_FRAME_COOKIE: cookie } = frame;
const origin = "https://closer.axtroai.com";
const env = { MARY_PILOT_TENANT_ID:"allowed", MARY_PILOT_AGENT_ID:"agent" };

function load(file, mocks) {
  const src = readFileSync(new URL("src/" + file,portal),"utf8");
  const compiled = ts.transpileModule(src, {fileName:file, compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
  }}).outputText;
  const exports = {};
  new vm.Script(compiled).runInNewContext({exports,Headers,AbortSignal,process:{env}, require(id){
    if (Object.hasOwn(mocks,id)) return mocks[id];
    throw Error("Unexpected import " + id);
  }});
  return exports;
}

test("Next restricts frame ancestors on exactly the private room, keeping ordinary portal routes denied",async()=>{
  const previous = globalThis.AsyncLocalStorage;
  try {
    globalThis.AsyncLocalStorage ??= AsyncLocalStorage;
    const {unstable_getResponseFromNextConfig: check} = requirePortal("next/experimental/testing/server");
    const headers = async pathname => (await check({url:origin+pathname,nextConfig})).headers;
    const room = await headers(path);
    assert.equal(room.get("x-frame-options"),null);
    assert.equal(room.get("content-security-policy").split(";")[0],
      "frame-ancestors https://billioncrm.com https://billionleadspro.com");
    assert.match(room.get("permissions-policy"),/camera=\(self/);
    for (const other of ["/login","/billion/mary/teste","/dashboard",path+"-other",path+"/child"]) {
      assert.equal((await headers(other)).get("x-frame-options"),"DENY");
    }
  } finally {
    if (previous === undefined) delete globalThis.AsyncLocalStorage;
    else globalThis.AsyncLocalStorage = previous;
  }
});

test("frame uses its own partitioned cookie on refresh and actions, ignoring forged headers and sibling routes",async()=>{
  const { NextRequest,NextResponse } = requirePortal("next/server");
  assert.deepEqual(cookie,{name:"__Secure-mary-room",path,secure:true,sameSite:"none",partitioned:true,httpOnly:true});
  assert.equal(frame.roomCookieOptions({maxAge:0}).maxAge,0);
  for(const pathname of [path,path+"-extra","/dashboard","/login"]) {
    const inside = pathname === path;
    const seen=[];
    const mocks = {
      "../closers/mary-frame.ts":frame,"../closers/mary-calendar.ts":calendar,"next/server":{NextResponse},
      "@supabase/ssr":{createServerClient(_url,_key,options){
        seen.push(options.cookieOptions);
        return {auth:{getUser:async()=>{
          if(inside) options.cookies.setAll([{name:cookie.name,value:"renewed",options:{maxAge:34560000}}]);
          return {data:{user:inside ? null : {id:"signed-in"}}};
        }}};
      }},
    };
    const {updateSession}=load("lib/supabase/middleware.ts",mocks);
    const response=await updateSession(new NextRequest(origin+pathname,{headers:{[marker]:"1"}}));
    assert.equal(response.status,200);
    const forwarded=response.headers.get("x-middleware-request-"+marker);
    assert.equal(forwarded,inside?"1":null);
    if(inside) {
      const serialized=response.headers.get("set-cookie");
      for(const attr of ["HttpOnly","Secure","Partitioned","SameSite=none","Path="+path,"Max-Age=1800"]) {
        assert.ok(serialized.toLowerCase().includes(attr.toLowerCase()),attr);
      }
    }
    const writes=[];
    const {createClient}=load("lib/supabase/server.ts",{...mocks,
      "next/headers":{cookies:async()=>({set:(...args)=>writes.push(args)}),headers:async()=>new Headers(forwarded?{[marker]:forwarded}:{})},
    });
    const client=await createClient();
    await client.auth.getUser();
    if (inside) {
      assert.equal(writes[0][2].maxAge,1800);
      assert.equal(writes[0][2].partitioned,true);
      assert.equal(writes[0][2].httpOnly,true);
    }
    assert.deepEqual(seen,inside?[cookie,cookie]:[undefined,undefined]);
  }
});

test("room uses the existing sign-in limit, fixed redirect, local sign-out and no slot redirects",async()=>{
  let limited=true;
  const actions=[];
  const {signIn,signOut}=load("lib/actions/auth.ts",{
    "next/headers":{headers:async()=>new Headers({[marker]:"1"})},
    "next/navigation":{redirect:url=>{throw Error("redirect "+url);}},
    "@/lib/closers/mary-calendar":calendar,"@/lib/closers/mary-frame":frame,
    "@/lib/auth-request-origin":{rateLimitClientIp:()=>"fixture"},
    "@/lib/rate-limit":{isRateLimited:key=>{assert.equal(key,"signin:fixture");return limited;}},
    "@/lib/supabase/server":{createClient:async()=>({auth:{
      signInWithPassword:async()=>{actions.push("login");return {error:null};},
      signOut:async({scope})=>{actions.push(scope);return {error:null};},
    }})},
  });
  const form=new FormData();
  form.set("mary_test","1");
  form.set("mary_slot","untrusted");
  assert.match((await signIn({},form)).error,/tentativas/);
  assert.equal(actions.length,0);
  limited=false;
  await assert.rejects(signIn({},form),{message:"redirect "+path});
  await assert.rejects(signOut(),{message:"redirect "+path});
  assert.deepEqual(actions,["login","local"]);
});

test("room checks the signed-in tenant before configuration and never starts media when rendered",async()=>{
  for(const state of ["missing","anonymous","foreign","member","error","ok","disabled","guided","used","readFail","absent","mismatch","nativeAbsent","nativeUsed","nativeMismatch","nativeReadFail","nativeReady"]) {
    const native=state.startsWith("native");
    if (native || ["guided","used","readFail","absent","mismatch"].includes(state)) env.MARY_GUIDED_LOOKUP_HASH="b".repeat(64);
    else delete env.MARY_GUIDED_LOOKUP_HASH;
    env.MARY_ABSENT_402_INTENT_HASH=createHash("sha256").update(state==="mismatch"?"other:agent:key":"allowed:agent:key").digest("hex");
    if(state==="used") delete env.MARY_ABSENT_402_INTENT_HASH;
    delete env.MARY_NATIVE_ABSENT_402_INTENT_HASH;
    if (native && state!=="nativeUsed") env.MARY_NATIVE_ABSENT_402_INTENT_HASH=createHash("sha256")
      .update(state==="nativeMismatch"?"other:agent:key":"allowed:agent:key").digest("hex");
    const calls=[];
    const jsx=(type,props)=>({type,props});
    const {default:page}=load("app/billion/mary/sala/page.tsx",{
      "node:crypto":{createHash}, "@/lib/paid-effects":{paidEffectIntentKey:()=>"key"},
      "@/lib/supabase/service":{createServiceRoleClient:()=>({rpc:()=>({abortSignal:async()=>{
        if(state==="readFail" || state==="nativeReadFail") throw Error("failed");
        if(native) return {data:state==="nativeReady"?"ready":"used",error:null};
        return {data:["used","absent","mismatch"].includes(state)?"guided":null,error:null};
      }})})},
      "react/jsx-runtime":{jsx,jsxs:jsx},
      "next/headers":{headers:async()=>new Headers(state==="missing"?{}:{[marker]:"1"})},
      "@/lib/closers/mary-frame":frame,
      "@/lib/closers/mary-calendar":calendar,
      "@/lib/supabase/server":{createClient:async()=>({
        auth:{getUser:async()=>({data:{user:state==="anonymous"?null:{id:"fixture"}}})},
        rpc:async name=>{assert.equal(name,"portal_tenant_overview");return {error:state==="error",data:{
          provisioned:true,tenant:{id:state==="foreign"?"other":"allowed"},role:state==="member"?"agent":"tenant_admin",
        }};},
      })},
      "@/app/(app)/agentes/[id]/testar/presentation-room":{PresentationRoom:"existing-room"},
      "@/app/login/login-form":{LoginForm:"login"},"./room-sign-out":{RoomSignOut:"exit"},
      "@/lib/portal-data":{fetchAgents:async()=>{calls.push("agents");return [{id:"agent"}];}},
      "@/lib/actions/agent-brain":{fetchAgentBrainStatus:async()=>{calls.push("brain");return {enabled:state!=="disabled",configured:true};}},
      "@/lib/actions/agent-video-config":{fetchAgentVideoConfigStatus:async()=>{calls.push("video");return {configured:true};}},
      "@/lib/closers/mary-pilot":{maryPilot:()=>({command:"fixture",nativePalId:native?"p11111111111":undefined})},
    });
    const tree=JSON.stringify(await page());
    const authorized=state==="ok" || state==="disabled" || !!env.MARY_GUIDED_LOOKUP_HASH;
    assert.equal(tree.includes("existing-room"),authorized);
    assert.equal(tree.includes('"absentCommand":"fixture"'),state==="absent" || state==="nativeAbsent");
    assert.match(tree,/billion-room/);
    assert.equal(tree.includes('"type":"login"'),state==="anonymous");
    assert.equal(tree.includes('"pilotCommand":"fixture"'),state==="ok" || state==="guided" || state==="nativeReady");
    if(["disabled","used","readFail","absent","mismatch","nativeUsed","nativeAbsent","nativeMismatch","nativeReadFail"].includes(state)) assert.ok(tree.includes('"pilotCommand":null'));
    assert.deepEqual(calls,authorized?["agents","brain","video"]:[]);
    assert.doesNotMatch(tree,/href|meetingToken|https?:\/\//);
  }
});
