// Only synthetic inputs and browser assertions. Never save media or transcripts.
const { chromium } = require("../../../../apps/portal/node_modules/@playwright/test");
const assert = require("node:assert/strict");
const {realpathSync} = require("node:fs");
const path = realpathSync(process.argv[2]);
if (!path.endsWith(".wav")) throw Error("Synthetic WAV required");
(async()=>{
  const b = await chromium.launch({channel:"chrome",args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-file-for-fake-audio-capture="+path+"%noloop"]});
  const origin = "http://127.0.0.1:3188";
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
      window.plays=0;
      AudioBufferSourceNode.prototype.start=function(...args) {
        window.plays++;
        window.startedAt=performance.now()+(args[0]-this.context.currentTime)*1000;
        window.playing=true;
        this.addEventListener("ended",()=>{window.playing=false;window.endedAt=performance.now()});
        return play.apply(this,args);
      };
    });
    await p.goto(origin);
    assert.equal(await p.isDisabled("#consent"),true);
    assert.equal(await p.evaluate(()=>new Promise(resolve=>{
      const ws = new WebSocket("ws://127.0.0.1:3188/live");
      ws.onopen=()=>resolve(false);
      ws.onerror=()=>resolve(true);
    })),true);
    const access = require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../../../../artifacts/local/closer-pt/.room"),"utf8");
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
      await p.click("#mic");
      await p.waitForFunction(()=>document.querySelector("#mic").getAttribute("aria-pressed")==="true");
      await p.waitForFunction(()=>window.plays>=3 && document.querySelector("#face").dataset.frame!==undefined);
      assert.match(await p.textContent("#heard"),/cust|preço|valor/i);
      console.log("Avatar, context, rendered frames, real local STT on synthetic mic, new voice and interruption passed");
    } finally {
      await p.click("#end");
      assert.ok(await p.evaluate(()=>!window.audioTracks || window.audioTracks.every(t=>t.readyState==="ended")));
    }
    assert.deepEqual(errors,[]);
    assert.equal(await p.locator("#avatar").getAttribute("src"),null);
  } finally {await b.close()}
})().catch(e=>{console.error(e.name,e.message.slice(0,90));process.exitCode=1;});
