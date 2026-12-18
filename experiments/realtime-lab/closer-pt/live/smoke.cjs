// Only synthetic inputs and browser assertions. Never save media or transcripts.
const assert = require("node:assert/strict");
const {realpathSync} = require("node:fs");
if (process.argv[2] === "--timings-only") {
  // No browser, network, local access file, or real microphone.
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "live.js"), "utf8");
  const nodes = {};
  const document = {
    getElementById: id => nodes[id] ??= {getContext:()=>null, dataset:{}, removeAttribute(){}, setAttribute(){}},
    addEventListener(){},
  };
  const timers = [];
  const ctx = {
    state:"running", currentTime:0, close:async()=>{},
    createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}),
    createBufferSource:()=>({connect(){}, start(){}, stop(){}, disconnect(){}}),
  };
  const run = {ready:true, connectedAt:0, delays:[], ctx, ws:{readyState:0, close(){}}};
  const sandbox = {document, window:document, location:{hash:""}, history:{replaceState(){}},
    performance:{now:()=>2500}, WebSocket:{OPEN:1}, run,
    clearTimeout(){}, clearInterval(){}, setTimeout:fn=>timers.push(fn)};
  const evaluate = code => require("node:vm").runInNewContext(code, sandbox);
  evaluate(source + "\nsession = run;");
  const play = (speechEnd, audible=true) => {
    run.turn = {speechEnd};
    const samples = new Int16Array(4800);
    if (audible) samples.fill(1000, 960);
    sandbox.bytes = samples.buffer;
    evaluate("audio(run, run.turn, bytes)");
  };
  play(undefined); // typed text or truncated audio
  play(1000, false);
  assert.equal(timers.length, 0);
  play(1000);
  evaluate("stopTurn(run, false)");
  timers.shift()(); // late callback after interruption
  assert.deepEqual(run.delays, []);
  play(1000);
  timers.shift()();
  assert.deepEqual(run.delays, [1605]); // 1500 ms plus 65 ms scheduling and 40 ms leading silence
  evaluate('finish(run, "Fim")');
  assert.match(nodes.timings.textContent, /2,5 s.*1605 ms/);
  assert.equal(nodes.rating.hidden, false);
  console.log("Local voice timing, silence, interruption and cleanup passed");
  process.exit(0);
}
const { chromium } = require("../../../../apps/portal/node_modules/@playwright/test");
const path = realpathSync(process.argv[2]);
if (!path.endsWith(".wav")) throw Error("Synthetic WAV required");
(async()=>{
  const b = await chromium.launch({channel:"chrome",args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-file-for-fake-audio-capture="+path+"%noloop"]});
  const kokoro = process.argv.includes("--kokoro");
  const origin = kokoro ? "http://127.0.0.1:3189" : "http://127.0.0.1:3188";
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(46000);
    const errors = [];
    p.on("websocket",ws=>ws.on("framereceived",event=>{
      if (typeof event.payload === "string") {
        const m=JSON.parse(event.payload);
        console.log("Server",m.type,m.g??"",m.text?.length??0);
      }
    }));
    p.on("pageerror",e=>errors.push(e.name));
    await p.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await p.addInitScript(()=>{
      if (location.protocol !== "http:") return;
      const media=navigator.mediaDevices, gum=media.getUserMedia.bind(media);
      media.getUserMedia=async c=>{
        const stream=await gum(c);
        window.audioTracks=stream.getTracks();
        return stream;
      };
      const play=AudioBufferSourceNode.prototype.start;
      const send=WebSocket.prototype.send;
      WebSocket.prototype.send=function(message) {
        if (JSON.parse(message).type==="audio") window.audioSentAt=performance.now();
        return send.call(this, message);
      };
      window.addEventListener("DOMContentLoaded",()=>{
        const face=document.querySelector("#face");
        new MutationObserver(()=>{
          if (window.audioSentAt && face.dataset.frame!==undefined) {
            window.frameAt??=performance.now();
          }
        }).observe(face,{attributes:true,attributeFilter:["data-frame"]});
      });
      window.plays=0;
      window.played=0;
      AudioBufferSourceNode.prototype.start=function(...args) {
        window.plays++;
        window.startedAt=performance.now()+(args[0]-this.context.currentTime)*1000;
        window.playing=true;
        this.addEventListener("ended",()=>{
          window.playing=false;
          window.endedAt=performance.now();
          window.played+=Math.max(0,Math.min(this.buffer.duration,this.context.currentTime-args[0]));
        });
        return play.apply(this,args);
      };
    });
    await p.goto(origin);
    assert.equal(await p.isDisabled("#consent"),true);
    assert.equal(await p.evaluate(()=>new Promise(resolve=>{
      const ws = new WebSocket("ws://"+location.host+"/live");
      ws.onopen=()=>resolve(false);
      ws.onerror=()=>resolve(true);
    })),true);
    const access = require("node:fs").readFileSync(require("node:path").resolve(__dirname,
      "../../../../artifacts/local/closer-pt",kokoro?".room-kokoro":".room"),"utf8");
    assert.ok(/^[a-f0-9]{64}$/.test(access));
    await p.goto("about:blank");
    await p.goto(origin+"/#"+access).catch(()=>{throw Error("Private launch failed")});
    assert.ok(p.url()===origin+"/");
    assert.equal(await p.isDisabled("#start"),true);
    await p.check("#consent");
    await p.click("#start");
    await p.waitForSelector("#controls");
    try {
      await p.waitForFunction(()=>document.querySelector("#avatar").naturalWidth>0);
      assert.equal(await p.evaluate(()=>!!window.audioTracks),false);
      const privateMode=(await p.textContent("#mode")).includes("Pri");
      if(process.argv.includes("--private"))assert.ok(privateMode);
      assert.equal((await p.textContent("#mode")).includes("Kokoro"),kokoro);
      const ask=async text=>{
        const before=await p.evaluate(()=>window.plays);
        await p.fill("#question",text);
        await p.click("#send");
        await p.waitForFunction(old=>window.plays>old && document.querySelector("#face").dataset.frame!==undefined,before);
        const first=await p.evaluate(()=>+document.querySelector("#face").dataset.frame);
        await p.waitForFunction(frame=>+document.querySelector("#face").dataset.frame>frame+2,first);
        return p.textContent("#reply");
      };
      const first=await ask("Vendo pipas artesanais em Maricá. O que você perguntaria ao meu cliente?");
      const started=await p.evaluate(()=>performance.now());
      await p.click("#interrupt");
      await p.waitForFunction(()=>!window.playing && document.querySelector("#face").hidden);
      const cut=await p.evaluate(t=>Math.round(window.endedAt-t),started);
      console.log("Interruption ms, browser click to ended incl Playwright",cut);
      const next=await ask("Que produto eu disse que vendo e em qual cidade?");
      assert.ok(first!==next && /pipa/i.test(next) && /maric[aá]/i.test(next),"Missing conversational context");
      await p.click("#interrupt");
      assert.doesNotMatch(await p.textContent("#timings"), / ms/);
      await p.click("#mic");
      await p.waitForFunction(()=>document.querySelector("#mic").getAttribute("aria-pressed")==="true");
      await p.waitForFunction(()=>window.plays>=3 && document.querySelector("#face").dataset.frame!==undefined);
      assert.ok(/cust|preço|valor/i.test(await p.textContent("#heard")),"Unexpected synthetic transcription");
      const timing=await p.evaluate(()=>({
        scheduledAudioMs: Math.round(window.startedAt-window.audioSentAt),
        firstCanvasMs: Math.round(window.frameAt-window.audioSentAt),
      }));
      assert.ok(timing.scheduledAudioMs>0 && timing.firstCanvasMs>0);
      console.log("Browser ms after completed audio submission",timing);
      await p.waitForFunction(()=>!window.playing && document.querySelector("#face").hidden);
      assert.match(await p.textContent("#timings"), /\d+ ms/);
      console.log("Approximate Web Audio playback ms across turns",await p.evaluate(()=>Math.round(window.played*1000)));
      console.log("Avatar, context, rendered frames, real local STT on synthetic mic, new voice and interruption passed");
    } finally {
      await p.click("#end");
      assert.ok(await p.evaluate(()=>!window.audioTracks || window.audioTracks.every(t=>t.readyState==="ended")));
    }
    assert.deepEqual(errors,[]);
    assert.equal(await p.locator("#avatar").getAttribute("src"),null);
  } finally {await b.close()}
})().catch(e=>{console.error(e.name,e.message.slice(0,90));process.exitCode=1;});
