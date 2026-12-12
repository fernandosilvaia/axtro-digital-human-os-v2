// Run against the local lab only, with a fictitious mono 16kHz WAV asking for a comparison.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const {chromium} = createRequire(new URL("../../apps/portal/package.json",import.meta.url))("@playwright/test");
const base = "http://127.0.0.1:3126";
if (!process.argv[2]?.startsWith("/")) throw Error("Informe o caminho absoluto do WAV sintético");
const browser = await chromium.launch({channel:"chrome", headless:true,args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-file-for-fake-audio-capture="+process.argv[2]]});
try {
  const page = await browser.newPage({viewport:{width:1280,height:840}});
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", m=>{ if(m.type()==="error") errors.push(m.text().slice(0,150)); });
  page.on("response",r=>{ if(!r.ok()) console.error(r.status(),r.url()); });
  page.on("request",r=>assert.ok(r.url().startsWith(base+"/")));
  page.setDefaultTimeout(12000);
  const click = name => page.getByRole("button",{name,exact:true}).first().click();
  const ready = () => page.getByText("Mary está falando",{exact:true}).waitFor();
  const ask = async text => {await page.fill("input",text); await click("Enviar"); await ready();};
  const response = await page.request.post(base+"/turn",{data:"test"});
  assert.equal(response.status(),403);
  assert.equal((await page.request.get(base+"/server.mjs")).status(),404);
  await page.goto(base);
  await click("Iniciar ensaio"); await ready();
  await click("Ligar câmera"); await page.waitForFunction(()=>document.querySelector("video").readyState>=2);
  await click("Desligar câmera");
  for (let i=0;i<2;i++) {
    await click("Falar");
    await page.getByText("Microfone ligado",{exact:true}).waitFor();
    if (i === 1) {
      await page.waitForTimeout(3050);
      if (await page.getByText("Enviar fala",{exact:true}).isVisible()) await click("Enviar fala");
    }
    await ready();
    console.log(await page.locator("#heard").textContent());
    assert.match(await page.locator("#speech").textContent(),/comparar a mesma proteção/);
  }
  await click("Interromper"); await click("Ouvir novamente"); await ready();
  await click("Term Life"); await page.getByText(/O Term Life protege/).first().waitFor(); await ready();
  await ask("Como funciona o IUL?");
  assert.match(await page.locator("#speech").textContent(),/universal indexado/);
  await page.screenshot({path:"/tmp/mary-3126.png"});
  await page.setViewportSize({width:375,height:812});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),375);
  await click("Interromper");
  await page.evaluate(()=>window.scrollTo(0,0));
  const height = await page.evaluate(()=>document.body.scrollHeight);
  await page.setViewportSize({width:375,height:height+12});
  await page.screenshot({path:"/tmp/mary-375.png"});
  await page.setViewportSize({width:375,height:812});
  await ask("Quero contratar");
  await click("Simular pedido de revisão"); await click("Confirmar simulação");
  assert.match(await page.locator("#speech").textContent(),/Nenhum pedido/);
  await click("Ligar câmera"); await page.waitForFunction(()=>document.querySelector("video").readyState>=2);
  await click("Falar"); await page.getByText("Microfone ligado",{exact:true}).waitFor();
  await click("Encerrar");
  assert.equal(await page.evaluate(()=>document.querySelector("video").srcObject),null);
  await click("Novo ensaio"); await ready();
  await page.fill("input","Não quero continuar"); await click("Enviar");
  await page.getByText("Ensaio encerrado",{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("Chrome OK");
} finally { await browser.close(); }
