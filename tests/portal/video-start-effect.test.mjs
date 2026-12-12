import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';
import * as lifeDeck from '../../apps/portal/src/lib/presentation/life-deck.ts';
import { providerLanguageCodes } from '../../apps/portal/src/lib/video-config.ts';
const source = await readFile(new URL('../../apps/portal/src/lib/actions/video-conversation.ts', import.meta.url), 'utf8');
function load(options = {}) {
  const calls = [];
  const requests = [];
  const admissions = [];
  const reservations = [];
  const provider = {async createConversation(input) {requests.push(input); calls.push('dispatch'); if (options.providerFailure) throw Error('synthetic provider ambiguity'); return {conversationId:'remote-fixture',conversationUrl:'https://example.daily.co/fixture'};}, async endConversation() {calls.push('compensate'); if(options.compensationFailure) throw Error('synthetic compensation ambiguity');}};
  const reservation = options.reservation ?? {outcome:'acquired',reservationId:'reservation-fixture',state:'reserved',providerUrl:null,providerRef:null};
  const mocks = new Map([
    ['node:crypto', crypto],
    ['@axtro/provider-tavus', {createTavusVideoConversationPort:()=>provider,VideoProviderError:class extends Error {}}],
    ['@/lib/knowledge',{fakeProvidersEnabled:()=>options.fake === true}],
    ['@/lib/rate-limit',{isRateLimited:()=>false}],['@/lib/video-cap',{VIDEO_CAP_MESSAGE:'capped'}],
    ['@/lib/portal-data',{async fetchTenantOverview(){return {provisioned:true,tenant:{id:'tenant-a',legal_name:'Synthetic'}};}, async fetchAgents(){return [{id:'agent-a',name:'Synthetic Agent'}];}}],
    ['@/lib/supabase/server',{async createClient(){return {auth:{async getUser(){return {data:{user:{app_metadata:{actor_id:'actor-fixture'}}}};}}};}}],
    ['@/lib/telemetry',{logError(){}}],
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
        return {outcome: options.replayAdmission ? 'replayed' : 'admitted',grant:{}};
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
  const exports={};new vm.Script(compiled).runInNewContext({exports,require(name){if(!mocks.has(name))throw Error(`unmocked ${name}`);return mocks.get(name);},process:{env:{TAVUS_API_KEY: options.missingKey?'':'synthetic-only',TAVUS_REPLICA_ID:''}},Error,Date});
  return {calls,requests,admissions,reservations,run:mode=>exports[mode==='video'?'startVideoConversation':'startPresentationConversation']('agent-a','synthetic-command',{})};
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
    outcome: "replayed", reservationId: "reservation-fixture", state: "committed",
    providerUrl: "https://example.daily.co/fixture", providerRef: "remote-fixture",
  };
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
    providerUrl: "https://example.daily.co/fixture", providerRef: "remote-fixture",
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
  assert.equal(video.admissions[0].externalRef, undefined);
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

test("presentation ignores name and digest, preserving recruitment and platform decks", async () => {
  for (const [vertical, kind] of [["life_insurance_recruitment", "sales"], ["metodo_silva", "platform"], [null, "sales"]]) {
    const h = load({config: { closer_vertical: vertical, presentation_kind: kind }, digest: "life_insurance_qualification"});
    const result = await h.run("presentation");
    assert.equal(result.deck.title, kind);
    assert.equal(h.requests[0].greeting, undefined);
    assert.equal(h.requests[0].languages, undefined);
    assert.match(h.requests[0].conversationalContext, /^sales-context/);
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
