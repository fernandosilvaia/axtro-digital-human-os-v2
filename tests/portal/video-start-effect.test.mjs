import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';
import { VideoProviderError, isTrustedTavusConversationUrl, TAVUS_CONVERSATION_ID_PATTERN } from '../../packages/provider-tavus/src/index.ts';
import * as lifeDeck from '../../apps/portal/src/lib/presentation/life-deck.ts';
import { providerLanguageCodes } from '../../apps/portal/src/lib/video-config.ts';
import { maryProfile, matchesMaryProfile } from '../../apps/portal/src/lib/closers/mary-premium.ts';
import * as pilot from '../../apps/portal/src/lib/closers/mary-pilot.ts';
const source = await readFile(new URL('../../apps/portal/src/lib/actions/video-conversation.ts', import.meta.url), 'utf8');
function load(options = {}) {
  const calls = [];
  const preflights = [];
  const timings = [];
  const requests = [];
  const admissions = [];
  const reservations = [];
  const provider = {async createConversation(input) {requests.push(input); calls.push('dispatch'); if(options.rejection) throw options.rejection; if (options.providerFailure) throw Error('synthetic provider ambiguity'); return {conversationId:'remote-fixture',conversationUrl:'https://tavus.daily.co/fixture',meetingToken:options.ticket};}, async endConversation() {calls.push('compensate'); if(options.compensationFailure) throw Error('synthetic compensation ambiguity');}};
  const reservation = options.reservation ?? {outcome:'reserved',reservationId:'reservation-fixture',state:'reserved',customerDeliveryState:'held',providerUrl:null,providerRef:null};
  const mocks = new Map([
    ['next/headers',{headers: async()=>({get:()=>options.outside ? null : '1'})}],
    ['@/lib/closers/mary-frame',{MARY_FRAME_HEADER:'x-axtro-mary-frame'}],
    ['@/lib/closers/mary-premium',{maryProfile,verifyMaryProfile:async()=>!options.wrongBrain}],
    ['@/lib/supabase/service',{createServiceRoleClient:()=>({rpc(name,args){
      preflights.push('read');
      if (options.env?.MARY_NATIVE_PAL_ID) {
        assert.equal(name,'portal_mary_native_status_service');
        assert.deepEqual({...args},{p_tenant_id:'tenant-a',p_agent_id:'agent-a',p_pal_id:options.env.MARY_NATIVE_PAL_ID,p_idempotency_key:'fixture-key'});
        return {abortSignal:async()=>options.readiness??{data:'ready',error:null}};
      }
      const guided = !!options.env?.MARY_GUIDED_LOOKUP_HASH;
      assert.equal(name,guided?'portal_mary_guided_ready_service':'portal_mary_generation_ready_service');
      assert.deepEqual({...args},{p_tenant_id:'tenant-a',p_agent_id:'agent-a',
        ...(guided?{p_idempotency_key:'fixture-key',p_persona_id:'pfixture',p_lookup_hash:options.env.MARY_GUIDED_LOOKUP_HASH}:{})});
      return {async abortSignal(signal){
        assert.ok(signal instanceof AbortSignal);
        if (options.readFailure) throw Error('private service error');
        return options.readiness ?? {data:true,error:null};
      }};
    }})}],
    ['@axtro/provider-openrouter',{verifyOpenRouterKey:async ({apiKey},amount)=>{
      preflights.push('key');
      assert.equal(apiKey,'fake'); assert.equal(amount,0.05); return !options.invalidKey;
    }}],
    ['@/lib/ai-budget/reservations',{AI_USAGE_LIMITS:{brain_generation:{maxCostUsd:0.05}},configuredOpenRouterGenerationModel(){
      if(options.invalidModel) throw new Error("model");
    }}],
    ['node:crypto', crypto], ['@/lib/closers/mary-pilot',pilot],
    ['@axtro/provider-tavus', {verifyPrivateTavusPresenter:async()=>!options.wrongBrain,createTavusVideoConversationPort:()=>provider,VideoProviderError,isTrustedTavusConversationUrl,TAVUS_CONVERSATION_ID_PATTERN}],
    ['@/lib/knowledge',{fakeProvidersEnabled:()=>options.fake === true}],
    ['@/lib/rate-limit',{isRateLimited:()=>false}],['@/lib/video-cap',{VIDEO_CAP_MESSAGE:'capped'}],
    ['@/lib/portal-data',{async fetchTenantOverview(){return {provisioned:true,role:options.role,tenant:{id:'tenant-a',legal_name:'Synthetic'}};}, async fetchAgents(){return [{id:'agent-a',status:options.status,name: options.agentName ?? 'Synthetic Agent'}];}}],
    ['@/lib/actions/agent-brain',{async fetchAgentBrainStatus(id) {
      assert.equal(id, 'agent-a');
      if (options.brainFailure) throw new Error("synthetic status failure");
      return options.brain ?? {configured:true, enabled:true};
    }}],
    ['@/lib/supabase/server',{async createClient(){return {auth:{async getUser(){return {data:{user:{app_metadata:{actor_id:'actor-fixture'}}}};}}};}}],
    ['@/lib/telemetry',{logError(){},logEvent(event,fields){
      if (options.logFailure) throw Error("telemetry unavailable");
      timings.push({event,...fields});
    }}],
    ['@/lib/video-config', {
      async resolveAgentVideoConfig() {
        if (options.configFailure) return { ok: false, error: 'unavailable' };
        return { ok: true, config: { configured: true, persona_id: 'pfixture', replica_id: null, language: 'portuguese', spoken_languages: null, ...options.config } };
      },
      async fetchKnowledgeDigest() { return options.digest ?? null; },
      providerLanguageCodes,
    }],
    ['@/lib/presentation/life-deck', lifeDeck],
    ['@/lib/presentation/deck',{buildSalesDeck:()=>({title:'sales', slides:[]}),buildPlatformDeck:()=>({title:'platform', slides:[]}),buildDeckContext:()=>'sales-context'}],
    ['@/lib/transcripts/register',{async prepareTavusWebhookCallback(){if(options.callbackFailure)throw Error('synthetic bind ambiguity');return {callbackUrl:'https://callback.invalid'};},async registerTranscriptPlaceholder(){return !options.missingReceipt;}}],
    ['@/lib/runtime/portal-channel-runtime-bridge',{
      async admitPortalChannel(input) {
        admissions.push(input);
        if (options.admissionDenied) return {outcome:'rejected',code:'bridge_disabled'};
        return {outcome: options.replayAdmission ? 'replayed' : 'admitted',grant:{grantId:'fixture-grant'}};
      },
      async assertPortalProviderDispatchActive(){return options.dispatchDenied ? {outcome:'rejected',code:'bridge_disabled'} : {outcome:'consumed'};},
      async bindPortalProviderChannel(){return options.bindingFailure ? {outcome:'rejected',code:'bridge_disabled'} : {outcome:'bound'};}
    }],
    ['@/lib/paid-effects',{
      isPaidEffectCommandId:()=>true,paidEffectIntentKey:()=> 'fixture-key',providerCorrelationLabel:()=> 'fixture-label',
      async beginProviderEffect(input){reservations.push(input);calls.push('reserve');return reservation;},async retryReleasedProviderEffect(_input,result){return result;},
      async commitProviderEffectOrCompensate(){calls.push('commit');},async releaseProviderEffect(){calls.push('release'); if(options.releaseFailure) throw Error('synthetic release refusal');},async fenceProviderFailure(){calls.push('unknown');},
      async compensateCommittedProviderEffect(input){return input.terminate();},async terminateProviderEffectForOperator(){return {outcome:'accepted'};},
    }],
  ]);
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};new vm.Script(compiled).runInNewContext({exports,require(name){if(!mocks.has(name))throw Error(`unmocked ${name}`);return mocks.get(name);},process:{env:{...options.env,TAVUS_API_KEY: options.missingKey?'':'synthetic-only',TAVUS_REPLICA_ID: options.defaultReplica ?? ''}},Error,Date,AbortSignal});
  return {calls,timings,preflights,requests,admissions,reservations,run:mode=>exports[mode==='video'?'startVideoConversation':'startPresentationConversation']('agent-a',options.command ?? 'synthetic-command',{})};
}
for(const mode of ['video','presentation']) for(const [label,options,expected] of [
  ['predispatch denial',{missingKey:true},'not_started'],
  ['admission denied',{admissionDenied:true},'not_started'],
  ['cap denied',{reservation:{outcome:'capped',reservationId:null}},'not_started'],
  ['prior unknown',{reservation:{outcome:'blocked_unknown',reservationId:null}},'possible'],
  ['dispatch claim denied and released',{dispatchDenied:true},'not_started'],
  ['dispatch claim denied but release refused',{dispatchDenied:true,releaseFailure:true},'possible'],
  ['callback ambiguity',{callbackFailure:true},'possible'],
  ['provider ambiguity',{providerFailure:true},'possible'],
  ['compensation ambiguity',{bindingFailure:true,compensationFailure:true},'possible'],
  ['committed room',{},'committed'],
]) test(`${mode} classifies ${label}`,async()=>{
  const h=load(options);const result=await h.run(mode);
  assert.equal(result.effect.schema_version,'2.0.0');assert.equal(result.effect.remoteEffect,expected);
  if(expected==='not_started')assert.equal(h.calls.includes('dispatch'),false);
  if(expected==='committed'){assert.ok(result.url);assert.deepEqual(h.calls,['reserve','dispatch','commit']);}
});
test('simulated presentation has no remote effect or paid reservation',async()=>{
  const h=load({fake:true,missingKey:true});const result=await h.run('presentation');
  assert.equal(result.simulated,true);assert.equal(result.effect.remoteEffect,'not_started');assert.deepEqual(h.calls,[]);
});

for (const mode of ["video", "presentation"]) {
  const reservation = {
    outcome: "replayed", reservationId: "reservation-fixture", state: "committed", customerDeliveryState:"held",
    providerUrl: "https://tavus.daily.co/fixture", providerRef: "remote-fixture",
  };
  test(`${mode} never dispatches or joins a terminal, incomplete or untrusted reservation`, async () => {
    for (const delta of [
      {state:"completed"}, {providerUrl:null}, {providerRef:"bad id"}, {providerUrl:"https://other.daily.co/fixture"},
      {customerDeliveryState:"voided"}, {customerDeliveryState:null}, {state:"reserved",customerDeliveryState:"voided"},
    ]) {
      const h = load({reservation:{...reservation,...delta}, replayAdmission:true});
      const result = await h.run(mode);
      assert.equal(result.effect.remoteEffect,"possible");
      assert.equal(result.url,null);
      assert.equal(result.conversationId,null);
      assert.deepEqual(h.calls,["reserve"]);
    }
  });
  test(`${mode} withholds a replay lacking a transcript receipt without ending the room`, async () => {
    const h = load({ reservation, missingReceipt: true, replayAdmission: true });
    const result = await h.run(mode);
    assert.equal(result.effect.remoteEffect, "possible");
    assert.equal(result.url, null);
    assert.equal(result.conversationId, null);
    if (mode === "presentation") assert.equal(result.deck, null);
    assert.deepEqual(h.calls, ["reserve"]);
  });
  test(`${mode} replays an activated room or one with a transcript receipt`, async () => {
    for (const options of [{ reservation }, { reservation: { ...reservation, customerDeliveryState: "activated" }, missingReceipt: true }]) {
      const h = load({ ...options, replayAdmission: true });
      const result = await h.run(mode);
      assert.equal(result.effect.remoteEffect, "committed");
      assert.equal(result.url, reservation.providerUrl);
      assert.equal(result.conversationId, reservation.providerRef);
      assert.deepEqual(h.calls, ["reserve"]);
    }
  });
  test(`${mode} still compensates the first dispatch if the transcript receipt is missing`, async () => {
    const h = load({ missingReceipt: true });
    const result = await h.run(mode);
    assert.equal(result.effect.remoteEffect, "possible");
    assert.equal(result.url, null);
    assert.deepEqual(h.calls, ["reserve", "dispatch", "commit", "compensate"]);
  });
}

test("presentation binds deck changes to admission only and withholds unproven or conflicting replays", async () => {
  const config = { closer_vertical: "life_insurance_qualification", language: "english" };
  const original = load({ config });
  await original.run("presentation");
  const ref = original.admissions[0].externalRef;
  assert.match(ref, /^[0-9a-f]{64}$/);
  const reservation = {
    outcome: "replayed", reservationId: "reservation-fixture", state: "committed",
    providerUrl: "https://tavus.daily.co/fixture", providerRef: "remote-fixture",
    customerDeliveryState: "activated",
  };
  for (const options of [
    { config: { ...config, language: "spanish" } },
    { config: { ...config, closer_vertical: "life_insurance_recruitment" } },
    { config: { ...config, persona_id: "changed" } },
    { config },
    { config, replayAdmission: true, bindingFailure: true },
  ]) {
    const h = load({ ...options, reservation });
    const result = await h.run("presentation");
    assert.equal(h.admissions[0].externalRef === ref, options.config === config);
    assert.deepEqual(JSON.parse(JSON.stringify(h.reservations)), JSON.parse(JSON.stringify(original.reservations)));
    assert.equal(result.effect.remoteEffect, "possible");
    assert.equal(result.deck, null);
    assert.equal(result.url, null);
    assert.equal(result.conversationId, null);
    assert.deepEqual(h.calls, ["reserve"]);
  }
  const video = load({ config });
  await video.run("video");
  assert.match(video.admissions[0].externalRef, /^[0-9a-f]{64}$/);
  assert.notEqual(video.admissions[0].externalRef, ref);
});

for (const [language, codes] of [
  ["portuguese", ["pt", "en", "es"]],
  ["english", ["en", "pt", "es"]],
  ["spanish", ["es", "pt", "en"]],
]) test(`presentation uses the server's insurance deck in ${language} for both rehearsal and provider`, async () => {
  const config = {
    closer_vertical: "life_insurance_qualification",
    language, spoken_languages: ["portuguese", "english", "spanish"],
    presentation_kind: "platform",
  };
  const rehearsal = load({ config, fake: true, missingKey: true });
  const fake = await rehearsal.run("presentation");
  assert.equal(fake.simulated, true);
  assert.deepEqual(rehearsal.calls, []);
  assert.equal(fake.deck.slides[0].id, "life-open");
  const h = load({ config, digest: "Synthetic reference." });
  const result = await h.run("presentation");
  assert.equal(result.effect.remoteEffect, "committed");
  assert.deepEqual(result.deck, fake.deck);
  assert.deepEqual(h.calls, ["reserve", "dispatch", "commit"]);
  const [request] = h.requests;
  assert.equal(request.language, language);
  assert.deepEqual(request.languages, codes);
  assert.equal(request.greeting, lifeDeck.LIFE_PRESENTATION[language].greeting);
  assert.ok(request.conversationalContext.startsWith(lifeDeck.LIFE_PRESENTATION[language].context));
  assert.match(request.conversationalContext, /Synthetic reference/);
  assert.ok(request.conversationalContext.length <= 5900);
  assert.doesNotMatch(request.conversationalContext, /sales-context|next_slide|go_to_slide/);
});

test("name and digest cannot override the platform or sales vertical", async () => {
  for (const [vertical, kind] of [["metodo_silva", "platform"], [null, "sales"]]) {
    const h = load({agentName:"Mary", brainFailure:true, config: { closer_vertical: vertical, presentation_kind: kind }, digest: "life_insurance_qualification"});
    const result = await h.run("presentation");
    assert.equal(result.deck.title, kind);
    assert.equal(h.requests[0].greeting, undefined);
    assert.equal(h.requests[0].languages, undefined);
    assert.match(h.requests[0].conversationalContext, /^sales-context/);
  }
});

for (const mode of ["video", "presentation"]) {
  for (const vertical of ["life_insurance_qualification", "life_insurance_recruitment"]) {
    test(`${mode} rejects replica fallback and missing brain before admission for ${vertical}`, async () => {
      for (const {config, ...options} of [
        {config: {configured:false}},
        {config: {persona_id:null, replica_id:"customreplica"}},
        {config: {persona_id:" "}},
        {config: {persona_id:"bad-id"}},
        {brain:{configured:false, enabled:true}},
        {brain:{configured:true, enabled:false}},
        {brainFailure:true},
      ]) {
        const h = load({...options, defaultReplica:"replicafixture", config:{...config, closer_vertical:vertical}});
        const result = await h.run(mode);
        assert.equal(result.effect.remoteEffect,"not_started");
        assert.equal(result.url,null);
        assert.deepEqual(h.admissions,[]);
        assert.deepEqual(h.calls,[]);
      }
    });
  }

  for (const [language, disclosure, career] of [
    ["portuguese", /assistente de IA/i, /carreira/i],
    ["english", /AI assistant/i, /career|working/i],
    ["spanish", /asistente de IA/i, /carrera/i],
  ]) {
    test(`${mode} protects Mary, generic insurance and recruitment in ${language}`, async () => {
      const refs = new Set();
      for (const [agentName, vertical] of [
        ["  mArY  ", "life_insurance_qualification"],
        ["Mary Other", "life_insurance_qualification"],
        ["Mary", "life_insurance_recruitment"],
      ]) {
        const h = load({agentName, config:{language, closer_vertical:vertical}, digest:'Sample "\n" reference'});
        const result = await h.run(mode);
        assert.equal(result.effect.remoteEffect, "committed");
        assert.deepEqual(h.calls, ["reserve", "dispatch", "commit"]);
        const [request] = h.requests;
        assert.equal(request.personaId, "pfixture");
        assert.equal(request.replicaId, undefined);
        assert.equal(request.language, language);
        assert.match(request.greeting, disclosure);
        assert.ok(request.greeting.length <= 400);
        assert.match(request.conversationalContext, /Sample/);
        assert.deepEqual(JSON.parse(request.conversationalContext.split("\n").at(-1)), {reference:'Sample "\n" reference'});
        assert.ok(request.conversationalContext.length <= 5900);
        if (mode === "video") assert.doesNotMatch(request.conversationalContext, /Slides manuais|Manual slides|Diapositivas manuales/);
        else assert.match(request.conversationalContext, /Slides manuais|Manual slides|Diapositivas manuales/);
        assert.doesNotMatch(request.conversationalContext, /sales-context|next_slide|go_to_slide|visita técnica|technical visit|FECHAMENTO FIRME|FIRM CLOSING/);
        if (vertical === "life_insurance_recruitment") {
          if (mode === "presentation") assert.equal(result.deck.title, "sales");
          assert.match(request.greeting, career);
          assert.doesNotMatch(request.greeting, /Mary|Term Life|IUL/);
        } else {
          const script = agentName === "Mary Other" ? lifeDeck.LIFE_PRESENTATION[language] : lifeDeck.maryPresentation(language);
          assert.equal(request.greeting, script.greeting);
          assert.match(request.conversationalContext, /Term Life/);
          assert.match(request.conversationalContext, /IUL/);
        }
        refs.add(h.admissions[0].externalRef);
      }
      assert.equal(refs.size, 3);
    });
  }
  test(`${mode} drops oversized references and binds the final context to admission`, async () => {
    const config = { closer_vertical: "life_insurance_qualification" };
    const first = load({config, digest:"fixture"});
    const second = load({config, digest:"\u0001".repeat(2200)});
    await first.run(mode);
    await second.run(mode);
    assert.notEqual(first.admissions[0].externalRef, second.admissions[0].externalRef);
    assert.deepEqual(JSON.parse(JSON.stringify(first.reservations)),JSON.parse(JSON.stringify(second.reservations)));
    assert.ok(second.requests[0].conversationalContext.startsWith(lifeDeck.LIFE_PRESENTATION.portuguese.context));
    assert.doesNotMatch(second.requests[0].conversationalContext, /"reference"/);
  });
}

test("video replay with a new admission or conflicting binding preserves the original room", async () => {
  const reservation = {
    outcome:"replayed", reservationId:"fixture", state:"committed", customerDeliveryState:"activated",
    providerUrl:"https://tavus.daily.co/fixture", providerRef:"remote-fixture",
  };
  const config = {closer_vertical:"life_insurance_qualification"};
  for (const options of [{}, {replayAdmission:true, bindingFailure:true}]) {
    const h = load({config, reservation, ...options});
    const result = await h.run("video");
    assert.equal(result.effect.remoteEffect, "possible");
    assert.equal(result.url, null);
    assert.equal(result.conversationId, null);
    assert.deepEqual(h.calls, ["reserve"]);
  }
});

test("regular free video keeps avatar fallback, Mary alone cannot choose insurance", async () => {
  const h = load({agentName:"Mary", defaultReplica:"replicafixture", brainFailure:true, config:{persona_id:null}});
  const result = await h.run("video");
  assert.equal(result.effect.remoteEffect, "committed");
  assert.equal(h.requests[0].replicaId, "replicafixture");
  assert.equal(h.admissions[0].externalRef, undefined);
  assert.doesNotMatch(h.requests[0].greeting, /Term Life|IUL/);
});

test("a configured provider cannot turn a Life rehearsal into a billable video", async () => {
  for (const vertical of ["life_insurance_qualification", "life_insurance_recruitment"]) {
    const h = load({fake:true, agentName:"Mary", config:{closer_vertical:vertical}});
    const video = await h.run("video");
    assert.equal(video.effect.remoteEffect, "not_started");
    assert.match(video.error, /simulação/);
    const presentation = await h.run("presentation");
    assert.equal(presentation.simulated, true);
    assert.deepEqual(h.admissions, []);
    assert.deepEqual(h.calls, []);
  }
});

test("missing configuration, persona or admission cannot start an insurance call", async () => {
  const config = { closer_vertical: "life_insurance_qualification" };
  for (const options of [{ configFailure: true }, { config: {...config, persona_id: null} }, { config, admissionDenied: true }]) {
    const h = load(options);
    const result = await h.run("presentation");
    assert.equal(result.effect.remoteEffect, "not_started");
    assert.equal(result.deck, null);
    assert.deepEqual(h.calls, []);
  }
});

const command = "00000000-1234-4123-8123-0123456789ab";
const privatePilot = {
  env:{MARY_PILOT_ENABLED:"true",MARY_PILOT_COMMAND_ID:command, MARY_PILOT_TENANT_ID:"tenant-a",MARY_PILOT_AGENT_ID:"agent-a",
    MARY_PILOT_PERSONA_ID:"pfixture",PORTAL_RUNTIME_BRIDGE_ENABLED:"true",OPENROUTER_API_KEY:"fake",PORTAL_PUBLIC_URL:"https://closer.axtroai.com"},
  command, role:"tenant_admin",status:"active",agentName:"Mary", config:{closer_vertical:"life_insurance_qualification",replica_id:"r6ae5b6efc9d"},
  reservation:{outcome:"reserved",state:"reserved",customerDeliveryState:"held",maxDurationSeconds:120,reservationId:"reservation-fixture"},
  ticket:"private-synthetic-12345",
};
test("approved private presentation reserves a single two minute room and never replays a ticket", async()=>{
  const h=load(privatePilot);
  const result=await h.run("presentation");
  assert.deepEqual(h.preflights,['read','key']);
  assert.equal(result.privateAccess.meetingToken,privatePilot.ticket);
  assert.equal(h.requests[0].privateRoom,true);
  assert.match(h.requests[0].greeting,/Billion Insurance Group/);
  assert.equal(h.requests[0].maxCallDurationSeconds,120);
  assert.equal(h.reservations[0].maxDurationSeconds,120);
  assert.equal(h.reservations[0].pilotGrantId,'fixture-grant');
  assert.ok(!JSON.stringify(h.reservations).includes(privatePilot.ticket));
  const replay=load({...privatePilot,replayAdmission:true,reservation:{...privatePilot.reservation,state:"committed"}});
  assert.equal((await replay.run("presentation")).url,null);
  assert.deepEqual(replay.requests,[]);
});
test("pilot denies ordinary video, another tenant, another command, a changed persona and a disabled brain",async()=>{
  for(const delta of [{wrongBrain:true},{role:"operator"},{command:"new"},{agentName:"Bia"},{status:"draft"},{brainFailure:true},
    {config:{...privatePilot.config,persona_id:"pa2dcc2d9c3e"}},{config:{...privatePilot.config,language:"english"}},
    {env:{...privatePilot.env,MARY_PILOT_TENANT_ID:"other"}},{env:{...privatePilot.env,MARY_PILOT_ENABLED:"false"}}]){
    const h=load({...privatePilot,...delta});
    assert.equal((await h.run("presentation")).effect.remoteEffect,"not_started");
    assert.deepEqual(h.requests,[]);
    assert.deepEqual(h.reservations,[]);
  }
  const h=load(privatePilot);
  assert.equal((await h.run("video")).effect.remoteEffect,"not_started");
  assert.deepEqual(h.requests,[]);
});
test("private presentation compensates unusable access before returning any link", async()=>{
  const h=load({...privatePilot,ticket:undefined});
  const result=await h.run("presentation");
  assert.equal(result.url,null);
  assert.deepEqual(h.calls,["reserve","dispatch","commit","compensate"]);
});

test("invalid generation key or unsupported model preserves private video admission", async()=>{
  for (const delta of [{invalidKey:true},{invalidModel:true}]) {
    const h=load({...privatePilot,...delta});
    const result=await h.run("presentation");
    assert.equal(result.effect.remoteEffect,"not_started");
    assert.match(result.error,/tentativa de vídeo foi preservada/);
    assert.deepEqual([h.admissions,h.reservations,h.requests],[[],[],[]]);
  }
});

test("private pilot preserves its attempt before admission if generation may be blocked", async()=>{
  for (const delta of [
    {readiness:{data:false,error:null}}, {readiness:{data:"true",error:null}},
    {readiness:{data:true,error:{message:'private service error'}}}, {readiness:{data:true}},
    {readiness:{data:null,error:null}}, {readFailure:true},
  ]) {
    const h=load({...privatePilot,...delta});
    const result=await h.run("presentation");
    assert.equal(result.effect.remoteEffect,"not_started");
    assert.match(result.error,/tentativa de vídeo foi preservada/);
    assert.doesNotMatch(JSON.stringify(result),/private service error|providerInFlight|unknown/);
    assert.deepEqual(h.preflights,['read']);
    assert.deepEqual([h.admissions,h.reservations,h.requests],[[],[],[]]);
  }
});

test("only the authorized private pilot checks service readiness", async()=>{
  const ordinary=load({readFailure:true});
  assert.equal((await ordinary.run("presentation")).effect.remoteEffect,"committed");
  assert.deepEqual(ordinary.preflights,[]);
  for (const delta of [{role:'operator'}, {command:'wrong'}, {env:{...privatePilot.env,MARY_PILOT_TENANT_ID:'other'}}]) {
    const h=load({...privatePilot,...delta});
    assert.equal((await h.run("presentation")).effect.remoteEffect,"not_started");
    assert.deepEqual(h.preflights,[]);
  }
});

test("local pilot uses only the scoped guided reservation and refuses readiness failure",async()=>{
  const opts={...privatePilot,invalidKey:true,invalidModel:true,
    env:{...privatePilot.env,OPENROUTER_API_KEY:"",MARY_GUIDED_LOOKUP_HASH:"c".repeat(64)}};
  const h=load(opts);
  const result=await h.run("presentation");
  assert.deepEqual(h.preflights,["read"]);
  assert.equal(result.privateAccess.meetingToken,privatePilot.ticket);
  assert.equal(h.reservations[0].guidedPilot,true);
  assert.equal(h.requests[0].maxCallDurationSeconds,120);
  assert.match(h.requests[0].greeting,/assistente de IA.+teste guiado/);
  for(const delta of [{readFailure:true},{readiness:{data:false,error:null}},{wrongBrain:true},{role:"operator"}]){
    const blocked=load({...opts,...delta});
    assert.equal((await blocked.run("presentation")).effect.remoteEffect,"not_started");
    assert.deepEqual(blocked.requests,[]);
  }
});

test("Tavus 402 identifies billing and preserves recovery without exposing the response", async()=>{
  const h=load({...privatePilot,rejection:new VideoProviderError("provider_rejected","sensitive provider details",402,"billing")});
  const result=await h.run("presentation");
  assert.match(result.error,/cobrança .*402/);
  assert.doesNotMatch(result.error,/sensitive|esgotado|zerado/);
  assert.equal(result.effect.remoteEffect,"possible");
  assert.equal(result.url,null);
  assert.ok(h.calls.includes("unknown"));
  assert.ok(!h.calls.includes("release"));
});

test("Mary native private pilot uses only the approved voice profile in the CRM frame",async()=>{
  const native = "00000000-1234-4123-8123-0123456789ac";
  const env={...privatePilot.env,OPENROUTER_API_KEY:"",MARY_GUIDED_LOOKUP_HASH:"c".repeat(64),
    MARY_NATIVE_PAL_ID:"p11111111111", MARY_NATIVE_COMMAND_ID:native};
  const opts={...privatePilot,env,command:native,invalidKey:true,invalidModel:true};
  const h=load(opts);
  const result=await h.run("presentation");
  assert.equal(result.privateAccess?.meetingToken,privatePilot.ticket,result.error);
  assert.deepEqual(h.preflights,["read"]);
  assert.equal(h.reservations[0].nativePalId,env.MARY_NATIVE_PAL_ID);
  assert.equal(h.reservations[0].guidedPilot,undefined);
  assert.equal(h.requests[0].personaId,env.MARY_NATIVE_PAL_ID);
  for (const [check,outcome] of [[h,"returned"],[load({...opts,providerFailure:true}),"unknown"],
    [load({...opts,rejection:new VideoProviderError("provider_rejected","private",402,"billing")}),"rejected"]]) {
    if (check!==h) assert.equal((await check.run("presentation")).effect.remoteEffect,"possible");
    assert.equal(check.timings.length,1);
    const {preparation_ms,provider_ms,finalize_ms,...meta}=check.timings[0];
    for (const ms of [preparation_ms,provider_ms,finalize_ms]) assert.ok(Number.isInteger(ms) && ms>=0);
    assert.deepEqual(meta,{event:"mary_native_room_timing",outcome,reservation_id:"reservation-fixture"});
    assert.equal(check.requests.length,1);
  }
  const noLog=load({...opts,logFailure:true});
  assert.equal((await noLog.run("presentation")).privateAccess?.meetingToken,privatePilot.ticket);
  assert.equal(noLog.requests.length,1);
  assert.equal(h.requests[0].privateRoom,true);
  assert.equal(h.requests[0].maxCallDurationSeconds,120);
  assert.deepEqual([...h.requests[0].languages],["pt","en","es"]);
  assert.match(h.requests[0].greeting,/representante virtual.+Sou uma IA/);
  for(const delta of [{wrongBrain:true},{outside:true},{command},{role:"operator"},
    {env:{...env,MARY_NATIVE_PAL_ID:""}},{env:{...env,MARY_NATIVE_COMMAND_ID:undefined}},
    {readiness:{data:"used",error:null}},{readiness:{data:"ready",error:{}}}]){
    const blocked=load({...opts,...delta});
    assert.equal((await blocked.run("presentation")).effect.remoteEffect,"not_started");
    assert.deepEqual([blocked.reservations,blocked.requests],[[],[]]);
  }
});

test("native profile rejects prompt, tools, language, perception and voice drift",()=>{
  const pal_id="p11111111111";
  const profile={...maryProfile,pal_id,dynamic_greeting:false,system_prompt_complete:true,disclosure_type:"auto",
    layers:{
      llm:{...maryProfile.layers.llm,speculative_inference:true,tools:[]},
      tts:{...maryProfile.layers.tts,tts_engine:"tavus-auto",tts_emotion_control:true},
      perception:{perception_model:"off",emotion_recognition:"auto",callouts:"off"},
      conversational_flow:{...maryProfile.layers.conversational_flow,voice_isolation:"near",idle_engagement:"off",
        idle_end_behavior:"wait",greeting_mode:"on_join",person_recognition:"off"},
    }};
  assert.equal(matchesMaryProfile(profile,pal_id),true);
  for (const delta of [{system_prompt:"other"},{languages:["pt"]},{tool_ids:["external"]},{context:"other"},
    ...[["tts",{voice_id:"other"}],["llm",{base_url:"other"}],["perception",{perception_model:"on"}]]
      .map(([layer,fields])=>({layers:{...profile.layers,[layer]:{...profile.layers[layer],...fields}}}))]){
    assert.equal(matchesMaryProfile({...profile,...delta},pal_id),false);
  }
});
