import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function setup() {
  const elements = { timings: {}, rating: {}, naturalness: {} };
  const context = { window: {}, document: { getElementById: id => elements[id] } };
  runInNewContext(readFileSync(new URL("timing.js", import.meta.url), "utf8"), context);
  let t;
  const meter = context.window.liaTiming.create(() => t);
  const pulse = (side, ms, level = .08) => {
    t = ms;
    meter[side](level);
  };
  return { meter, elements, pulse, label: () => elements.timings.textContent };
}

test("Only paired speech counts, from final local voice to first remote onset", () => {
  const { meter, elements, pulse, label } = setup();
  pulse("local", -600); pulse("local", -500);
  pulse("remote", 0); pulse("remote", 100);
  assert.doesNotMatch(label(), / ms$/);
  pulse("local", 500); pulse("local", 600); pulse("local", 700, .001);
  pulse("remote", 1260); pulse("remote", 1360); pulse("remote", 1460);
  assert.match(label(), /660 ms$/);
  pulse("local", 1750); pulse("local", 1850);
  pulse("remote", 2800); pulse("remote", 2900);
  meter.stop();
  pulse("local", 3100); pulse("local", 3200); pulse("remote", 4000); pulse("remote", 4100);
  assert.match(label(), /660 \/ 950 ms$/);
  assert.equal(elements.rating.hidden, false);
});

test("A single noise spike after the question cannot move the confirmed endpoint", () => {
  const { pulse, label } = setup();
  pulse("remote", -650); pulse("remote", -550);
  pulse("local", 0); pulse("local", 100); pulse("local", 850);
  pulse("remote", 1000); pulse("remote", 1100);
  assert.match(label(), /900 ms$/);
});

test("Ignore noise, overlapping speech, stale replies and unavailable observers", () => {
  const { meter, pulse, label } = setup();
  pulse("local", 0, NaN); pulse("local", 50);
  pulse("remote", 700); pulse("remote", 800);
  pulse("local", 900); pulse("local", 1000);
  pulse("remote", 1010); pulse("remote", 1120);
  pulse("local", 1600); pulse("local", 1700); pulse("remote", 17000); pulse("remote", 17100);
  meter.stop();
  assert.match(label(), /Sem par/);
  const next = setup();
  next.meter.unavailable();
  next.meter.stop();
  assert.match(next.label(), /indisponível/);
});
