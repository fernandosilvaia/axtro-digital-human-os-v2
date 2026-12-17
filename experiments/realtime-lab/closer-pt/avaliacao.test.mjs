import {test} from "node:test";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)("../../../apps/portal/node_modules/@playwright/test");

test("ficha local preserva lacunas e separa tarifa, excedente e custo medido",async t=>{
  const browser=await chromium.launch({channel:"chrome"});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:750}});
  const external=[];
  page.on("request",request=>{if(!request.url().startsWith("file:"))external.push(request.method())});
  await page.goto(new URL("avaliacao.html",import.meta.url).href);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const read=id=>page.textContent("#"+id);
  assert.equal(await read("price0"),"US$ 0,590/min");
  assert.equal(await read("price1"),"US$ 0,200/min");
  assert.equal(await read("price2"),"US$ 0 de API");
  await page.fill("#volume","0");
  assert.match(await read("price0"),/Verifique/);
  await page.fill("#volume","200");
  await page.fill("#mac","15");
  assert.equal(await read("subtotal0"),"US$ 67,75 no mês");
  assert.equal(await read("subtotal1"),"US$ 36,00 no mês");
  assert.equal(await read("price2"),"US$ 0,075/min");
  await page.fill("#amount","0.32");
  await page.fill("#used","2");
  assert.match(await read("actual"),/0,1600/);
  await page.fill("#used","0");
  assert.match(await read("actual"),/Informe/);
  for(let n=0;n<12;n++){
    assert.match(await read("result"),/Preencha/);
    await page.locator("select").nth(n).selectOption("4");
  }
  assert.match(await read("result"),/Empate/);
  await page.selectOption("#r2c2","5");
  assert.equal(await read("result"),"Sua preferência foi Kokoro.");
  await page.selectOption("#r0c0","");
  assert.match(await read("result"),/Preencha/);
  assert.deepEqual(external,[]);
});
