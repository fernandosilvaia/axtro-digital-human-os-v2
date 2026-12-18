import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {createRequire} from "node:module";
import {room,simulate} from "./server.mjs";
import {profile,safeProfile,tavus} from "./provider.mjs";
import controls from "./control.schema.json" with {type:"json"};
import pal from "./pal.schema.json" with {type:"json"};
const {chromium}=createRequire(import.meta.url)("../../../../apps/portal/node_modules/@playwright/test");
const [start,end]=controls.examples;
const id="ptest12345", key="synthetic-key-only", pin="a".repeat(64);
const valid={...profile,pal_id:id};
const json=body=>Response.json(body);
const logs=[];
const port=simulate();
const sdk=()=>`window.Daily={createFrame(el){
  el.append(document.createElement("div"));
  const handlers={};
  window.steps=[];
  window.speak=()=>{
    for(const t of [-600,-500]){
      window.tick=t;
      handlers["remote-participants-audio-level"]({participantsAudioLevel:{simulated:.3}});
    }
    for(const t of [0,100,200]){
      window.tick=t;
      handlers["local-audio-level"]({audioLevel:.2});
    }
    for(const t of [800,900]){
      window.tick=t;
      handlers["remote-participants-audio-level"]({participantsAudioLevel:{simulated:.3}});
    }
  };
  return {
    on(event,fn){handlers[event]=fn},
    join(options){
      if(window.holdJoin){
        window.events=handlers;
        return new Promise(done=>window.enter=done);
      }
      window.joined=options.startVideoOff && options.videoSource===false && options.token==="simulation-only-not-valid";
    },
    startLocalAudioLevelObserver(ms){
      steps.push("local:"+ms);
      if(window.failure==="sync") throw Error("offline");
      return Promise.resolve();
    },
    startRemoteParticipantsAudioLevelObserver(ms){
      steps.push("remote:"+ms);
      return window.failure==="async"?Promise.reject(Error("offline")):Promise.resolve();
    },
    stopLocalAudioLevelObserver(){steps.push("stop-local")},
    stopRemoteParticipantsAudioLevelObserver(){steps.push("stop-remote")},
    destroy(){steps.push("destroy");window.cleaned=true}
  };
}};`;
async function lab(t,opts={}) {
  const {server,finish}=room({pin,sdk,log:e=>logs.push(e),...opts});
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async()=>{await finish();server.close();server.closeAllConnections();});
  const origin="http://127.0.0.1:"+server.address().port;
  const send=(message,headers={})=>fetch(origin+"/control",{method:"POST",body:JSON.stringify(message),
    headers:{"sec-fetch-site":"same-origin","content-type":"application/json","x-room":pin,origin,...headers}});
  return {origin,send,finish};
}

test("perfil dedicado, privacidade e idioma obrigatórios antes de uma única criação",async()=>{
  assert.ok(safeProfile(valid,id));
  for (const bad of [...pal.not.enum,{pal_id:"pother"},{callback_url:"https://example.invalid"},{languages:["en"]},
    {layers:{...profile.layers,llm:{tools:[{}]}}},{tool_ids:["other"]},{document_tags:["other"]},{system_prompt:"other"}]){
    assert.equal(safeProfile(Object.keys(bad).length?{...valid,...bad}:bad,id),false);
  }
  let count=0;
  await assert.rejects(tavus(key,id,async()=>{count++;return json({...valid,callback_url:"other"});}).start());
  assert.equal(count,1);
  const calls=[];
  const provider=tavus(key,id,async(url,init)=>{
    assert.equal(init.headers["x-api-key"],key);
    assert.equal(init.redirect,"error");
    calls.push(url);
    if (init.method==="GET") return json(valid);
    if (url.endsWith("/end")) return new Response(null,{status:204});
    const payload=JSON.parse(init.body);
    assert.equal(payload.require_auth,true);
    assert.equal(payload.max_participants,2);
    assert.equal(payload.face_id,profile.default_face_id);
    assert.equal(payload.pal_id,id);
    assert.deepEqual(payload.properties,{languages:["pt"],max_call_duration:120,participant_left_timeout:10,
      participant_absent_timeout:60,enable_recording:false,enable_closed_captions:false});
    return json({conversation_id:"ctest",conversation_url:"https://tavus.daily.co/ctest",meeting_token:"simulation-only-not-valid"});
  });
  await provider.end((await provider.start()).conversationId);
  assert.deepEqual(calls.map(u=>u.replace("https://tavusapi.com/v2","")),["/pals/"+id,"/conversations","/conversations/ctest/end"]);
});

test("aceite, origem, autorização efêmera, replay e acesso privado",async t=>{
  const {origin,send}=await lab(t);
  assert.equal((await fetch(origin+"/.env")).status,404);
  assert.match((await fetch(origin+"/timing.js")).headers.get("content-type"),/^text\/javascript/);
  for(const input of controls.not.enum) assert.equal((await send(input)).status,400);
  for(const hdr of [{origin:"http://other.invalid"},{"x-room":"b".repeat(64)},{"sec-fetch-site":"cross-site"}])
    assert.equal((await send(start,hdr)).status,403);
  const r=await send(start);
  assert.equal(r.headers.get("cache-control"),"no-store");
  assert.equal((await r.json()).schema_version,"2.0.0");
  assert.equal((await send(start)).status,409);
  assert.equal((await send(end)).status,204);
  for(const s of [pin,key,"simulation-only-not-valid"])assert.ok(!JSON.stringify(logs).includes(s));
  const expired=await lab(t,{admitMs:0});
  assert.equal((await expired.send(start)).status,409);
});

test("encerrar na criação ainda pendente retira a sala sem publicar ingresso atrasado",async t=>{
  const wait=Promise.withResolvers(),called=Promise.withResolvers();
  let closes=0;
  const {send,finish}=await lab(t,{port:{
    async start(){called.resolve();await wait.promise;return port.start()},
    async end(){closes++},
  }});
  const late=send(start);
  await called.promise;
  assert.equal((await send(start)).status,409);
  const a=finish(),b=finish();
  wait.resolve();
  assert.deepEqual(await Promise.all([a,b]),[true,true]);
  assert.equal((await late).status,502);
  assert.equal(closes,1);
});

test("sala malformada é compensada, resultado incerto bloqueia repetição e custo",async t=>{
  let closes=0;
  for (const invalid of [{meetingToken:undefined},{conversationUrl:"https://tavus.daily.co.example.invalid/abc"}]){
    const {send}=await lab(t,{port:{async start(){return {...await port.start(),...invalid}},async end(){closes++}}});
    assert.equal((await send(start)).status,502);
    assert.equal((await send(start)).status,409);
  }
  assert.equal(closes,2);
  const {send}=await lab(t,{port:{async start(){throw new Error("generic")}}});
  assert.equal((await send(start)).status,502);
  assert.equal((await send(end)).status,502);
  assert.equal((await send(start)).status,409);
});

test("cancelar durante a verificação do perfil impede a cobrança",async t=>{
  const check=Promise.withResolvers(),checking=Promise.withResolvers();
  const sent=[];
  const provider=tavus(key,id,async(url,init)=>{
    sent.push(init.method);
    checking.resolve();
    await check.promise;
    return json(valid);
  });
  const {send,finish}=await lab(t,{port:provider});
  const late=send(start);
  await checking.promise;
  const done=finish();
  check.resolve();
  assert.equal(await done,true);
  assert.equal((await late).status,409);
  assert.deepEqual(sent,["GET"]);
});

test("eco de credencial no ingresso é bloqueado com encerramento",async t=>{
  let ended=0;
  const token="fake-secret-that-is-not-a-token";
  const provider=tavus(token,id,async(url,init)=>{
    if(init.method==="GET")return json(valid);
    if(url.endsWith("/end")){ended++;return new Response(null,{status:204});}
    return json({conversation_id:"ctest",conversation_url:"https://tavus.daily.co/ctest",meeting_token:token});
  });
  const {send}=await lab(t,{port:provider});
  const response=await send(start);
  assert.equal(response.status,502);
  assert.equal((await response.text()).includes(token),false);
  assert.equal(ended,1);
});

test("não envia chave refletida no caminho de encerramento",async t=>{
  const requests=[];
  const provider=tavus(key,id,async(url,init)=>{
    requests.push(url);
    if(init.method==="GET")return json(valid);
    return json({conversation_id:"c"+key,conversation_url:"https://tavus.daily.co/ctest",meeting_token:"simulation-only-not-valid"});
  });
  const {send}=await lab(t,{port:provider});
  assert.equal((await send(start)).status,502);
  assert.equal((await send(end)).status,502);
  assert.equal(requests.length,2);
  assert.equal(JSON.stringify([requests,logs]).includes(key),false);
});

test("limite do servidor fecha mesmo sem aba ou com a aba suspensa",async t=>{
  const closed=Promise.withResolvers();
  const {send}=await lab(t,{limitMs:100,port:{...port,async end(value){closed.resolve(value)}}});
  assert.equal((await send(start)).status,200);
  assert.equal(await closed.promise,"fake-room");
  assert.equal((await send(start)).status,409);
});

test("falha antes da entrada, código seguro, cancelamento único e conexão tardia",async t=>{
  const b=await chromium.launch({channel:"chrome"});
  t.after(()=>b.close());
  for(const mode of ["connection","unknown","timeout"]){
    let closed=0;
    const {origin}=await lab(t,{port:{...port,async end(){closed++}}});
    const page=await b.newPage();
    page.setDefaultTimeout(4500);
    await page.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.clock.install();
    await page.addInitScript(()=>{
      window.holdJoin=true;
      navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[]});
    });
    await page.goto(origin+"/#"+pin);
    await page.check("#consent");
    await page.check("#cost");
    await page.click("#start");
    await page.waitForFunction(()=>window.enter!==undefined);
    await page.evaluate(()=>{window.events.loaded();window.events["joining-meeting"]()});
    assert.match(await page.innerText("#status"),/Conectando/);
    await page.clock.fastForward(mode==="timeout"?46000:39000);
    await page.evaluate(mode=>{
      window.events.error({errorMsg:"private-string",error:{
        type:mode==="connection"?"connection-error":"private-string",
        details:{on:mode==="connection"?"room-lookup":"private-string",uri:"private-string"}}});
      window.events["left-meeting"]();
      window.enter();
      window.events.loaded();
    },mode);
    await page.waitForFunction(()=>/Falha na sala|Tempo de conexão/.test(document.querySelector("#status").textContent));
    assert.match(await page.innerText("#status"),mode==="timeout"?/Tempo de conexão/:
      mode==="connection"?/room-lookup · connection-error/:/entrada · sem código/);
    assert.doesNotMatch(await page.innerText("body"),/private-string|simulation-only-not-valid/);
    assert.equal(await page.innerText("#timings"),"");
    assert.ok(await page.isHidden("#rating"));
    assert.deepEqual(await page.evaluate(()=>window.steps),["destroy"]);
    assert.equal(closed,1);
    await page.close();
  }
});

test("Chrome sem rede externa, SDK local, recusa de microfone, entrada e fim",async t=>{
  const b=await chromium.launch({channel:"chrome"});
  t.after(()=>b.close());
  for(const scenario of ["bundle","levels","sync","async"]) {
    const realSdk=scenario==="bundle";
    const {origin}=await lab(t,realSdk?{sdk:undefined}:{});
    const page=await b.newPage({viewport:{width:390,height:760}});
    page.setDefaultTimeout(4500);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.name));
    await page.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.addInitScript(()=>{
      if (location.protocol!=="http:") return;
      navigator.mediaDevices.getUserMedia=async()=>{
        if(!window.permitted)throw Error("denied");
        return {getTracks:()=>[{stop(){window.cleanedInput=true}}]};
      };
    });
    await page.goto(origin);
    assert.ok(await page.isDisabled("#consent"));
    await page.goto("about:blank");
    await page.goto(origin+"/#"+pin);
    await page.waitForFunction(()=>!document.querySelector("#consent").disabled);
    assert.equal(page.url(),origin+"/");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.ok(await page.isDisabled("#start"));
    if(realSdk){
      assert.equal(await page.evaluate(()=>typeof window.Daily.createFrame),"function");
    }else{
      await page.check("#consent");
      assert.ok(await page.isDisabled("#start"));
      await page.check("#cost");
      await page.click("#start");
      await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("indisponível"));
      await page.evaluate(mode=>{
        window.permitted=true;
        window.failure=mode;
        const create=window.liaTiming.create;
        window.liaTiming.create=()=>create(()=>window.tick);
      },scenario);
      await page.click("#start");
      await page.waitForFunction(()=>window.joined&&window.cleanedInput);
      assert.ok(await page.isHidden("#rating"));
      await page.evaluate(()=>window.speak());
      const measured=await page.innerText("#timings");
      assert.match(measured,scenario==="levels"?/600 ms/:/indisponível/);
      assert.match(await page.innerText("#status"),/Converse com a Lia/);
      const other=await b.newPage();
      await other.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[]});});
      await other.goto(origin+"/#"+pin);
      await other.check("#consent");
      await other.check("#cost");
      await other.click("#start");
      await other.waitForFunction(()=>document.querySelector("#status").textContent.includes("usada"));
      assert.equal(logs.at(-1).event,"access_issued");
      await other.close();
      await page.click("#end");
      await page.waitForFunction(()=>window.cleaned&&!document.querySelector("#summary").hidden);
      assert.deepEqual(await page.evaluate(()=>window.steps),["local:100",...(scenario==="sync"?[]:["remote:100"]),
        "stop-local","stop-remote","destroy"]);
      await page.evaluate(()=>window.speak());
      assert.equal(await page.innerText("#timings"),measured);
      assert.ok(await page.isVisible("#rating"));
      assert.equal(await page.inputValue("#naturalness"),"");
      await page.click("summary");
      await page.fill("#seconds","120");
      await page.fill("#usd","0.70");
      assert.match(await page.innerText("#rate"),/0,3500/);
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
