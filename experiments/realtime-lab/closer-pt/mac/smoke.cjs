// Chrome uses a synthetic microphone, never the operator's input.
const { chromium } = require("../../../../apps/portal/node_modules/@playwright/test");
const assert = require("node:assert/strict");
const {realpathSync} = require("node:fs");
const path = realpathSync(process.argv[2]);
if (!path.endsWith(".wav")) throw Error("Synthetic WAV required");
(async()=>{
  const browser = await chromium.launch({channel:"chrome",args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-file-for-fake-audio-capture="+path+"%noloop"]});
  const origin="http://127.0.0.1:3187";
  try{
    const page=await browser.newPage();
    page.setDefaultTimeout(16000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.name));
    await page.route(/^https?:/, r=>new URL(r.request().url()).origin === origin?r.continue():r.abort());
    await page.addInitScript(()=>{
      const media=navigator.mediaDevices, gum=media.getUserMedia.bind(media);
      media.getUserMedia=async c=>{
        const stream=await gum(c);
        window.audioTracks=stream.getTracks();
        return stream;
      };
    });
    await page.goto(origin);
    assert.ok(await page.locator("#begin").isDisabled());
    assert.equal((await page.request.post(origin+"/start",{headers:{Origin:"https://example.org","X-Lab-Consent":"synthetic-pt-v1"}})).status(),403);
    const plain = {Origin:origin, "Content-Type":"text/plain"};
    assert.equal((await page.request.post(origin+"/ask/1",{headers:plain,data:"oi"})).status(),403);
    await page.check("#ok");
    await page.click("#begin");
    try{
      await page.waitForFunction(()=>document.querySelector("video").currentTime>0.1);
      assert.equal(await page.locator("video").evaluate(v=>v.videoWidth),540);
      await page.click("#pause");
      assert.ok(await page.locator("video").evaluate(v=>v.paused));
      await page.click("#mic");
      await page.waitForFunction(()=>document.querySelector("#mic").textContent.includes("Terminei"));
      await page.waitForTimeout(4700);
      await page.click("#mic");
      await page.waitForFunction(()=>document.querySelector("video").src.endsWith("/price.mp4"));
      assert.ok(await page.evaluate(()=>window.audioTracks.every(track=>track.readyState==="ended")));
      assert.equal((await page.request.post(origin+"/ask/1",{headers:plain,data:"oi"})).status(),400);
      await page.fill("#question",process.argv.includes("--semantic")
        ? "Meu time de vendas já dá conta. Por que eu precisaria disso?" : "Já tenho vendedores.");
      await page.click("#send");
      await page.waitForFunction(()=>document.querySelector("video").src.endsWith("/team.mp4") && document.querySelector("video").currentTime>0);
      await page.fill("#question","Isso se paga em quanto tempo?");
      await page.press("#question","Enter");
      await page.waitForFunction(()=>document.querySelector("video").src.endsWith("/return.mp4") && document.querySelector("video").currentTime>0);
      await page.route("**/crm.mp4",r=>r.abort());
      await page.click('[data-topic="crm"]');
      await page.waitForFunction(()=>document.querySelector("video").src.endsWith("/crm.wav") && document.querySelector("video").currentTime>0);
      await page.click('[data-topic="cost"]');
      await page.waitForFunction(()=>document.querySelector("video").src.endsWith("/cost.mp4"));
      let sends = 0;
      page.on("request", r => { if (r.url().includes("/hear/")) sends++; });
      await page.evaluate(()=>{
        Worklet.prototype.addModule = () => new Promise(resolve => { window.releaseModule = resolve; });
      });
      await page.click("#mic");
      await page.waitForFunction(()=>window.audioTracks.some(t=>t.readyState==="live"));
      await page.waitForFunction(()=>window.audioTracks.every(t=>t.readyState==="ended"),null,{timeout:11200});
      await page.evaluate(()=>window.releaseModule());
      await page.waitForTimeout(300);
      assert.equal(sends,0);
      assert.deepEqual(errors,[]);
      console.log("PT-BR voice and typed intents, price, team, ROI, video, interruption, fallback and microphone cleanup verified");
    } finally {
      if(await page.locator("#end").isVisible()) await Promise.all([page.waitForResponse(r=>r.url().endsWith("/close")),page.click("#end")]);
    }
  }finally{await browser.close()}
})().catch(err=>{ console.error(err);process.exitCode=1; });
