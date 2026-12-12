import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLifeDeck, LIFE_PRESENTATION } from "../../apps/portal/src/lib/presentation/life-deck.ts";
import { enforceLifeInsuranceCompliance } from "../../apps/portal/src/lib/brain/compliance-sentinel.ts";

for (const [language, ai, cost, uncertainty, license] of [
  ["portuguese", /assistente de IA/i, /perda da cobertura/, /projeções/, /agente licenciado/],
  ["english", /AI assistant/i, /lapsing/, /projections/, /licensed agent/],
  ["spanish", /asistente de IA/i, /caduque/, /proyecciones/, /agente con licencia/],
]) test(`educational life chapters and manual questions in ${language}`, () => {
  const deck = buildLifeDeck({ language, agentName: "Fixture", tenantName: "Display Only" });
  assert.deepEqual(deck.slides.map(s => s.id), [
    "life-open", "life-discovery", "life-term", "life-renewal", "life-iul",
    "life-costs", "life-compare", "life-review", "life-next",
  ]);
  assert.match(deck.slides[0].subtitle, ai);
  assert.match(deck.slides[0].subtitle, /Fixture.*Display Only/);
  assert.match(deck.slides[5].bullets.join(" "), cost);
  assert.match(deck.slides[6].bullets.join(" "), /Term Life.*IUL/);
  assert.match(deck.slides[7].bullets.join(" "), uncertainty);
  assert.match(deck.slides[8].note, license);
  const { greeting, context } = LIFE_PRESENTATION[language];
  assert.match(greeting, ai);
  assert.ok(greeting.length <= 400);
  assert.ok(context.length < 850);
  assert.doesNotMatch(greeting + context, /Fixture|Display Only/);
  for (const s of deck.slides) {
    assert.ok(s.bullets.length >= 2 && s.bullets.length <= 3);
    assert.match(s.note, /\?$/);
    assert.doesNotMatch(JSON.stringify(s), /[$%]|next_slide|go_to_slide/);
    for (const text of [s.title, s.subtitle, ...s.bullets, s.note]) {
      assert.deepEqual(enforceLifeInsuranceCompliance(text, language).violations, [], text);
    }
  }
  assert.deepEqual(enforceLifeInsuranceCompliance(greeting, language).violations, []);
});
