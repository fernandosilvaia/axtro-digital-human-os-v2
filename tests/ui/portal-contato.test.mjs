import assert from "node:assert/strict";
import { test } from "node:test";
import { createDelivery } from "../../apps/portal/src/app/contato/delivery.ts";
import slots from "../../apps/portal/src/app/contato/schedule.schema.json" with {type:"json"};
import { calendarFile, preferredDates, validSlots, workingDay } from "../../apps/portal/src/app/contato/contract.ts";

const now = new Date("2026-12-18T01:00:00Z"); // Thursday evening in Brasília
const sample = {
  name: "João D'Ávila", phone: "(11) 91234-5678", email: "cliente@example.org",
  intent: "test", date: "2026-12-18", period: "10:00", consent: "contact", website: "", plan: "Essencial",
};
function form(changes = {}) {
  const data = new FormData();
  const defaults = changes.intent === "info" ? { company: "Exemplo & Cia", phone: undefined } : {};
  for (const [field, value] of Object.entries({ ...sample, ...defaults, ...changes })) {
    if (value !== undefined) data.append(field, value);
  }
  return data;
}
function mock() {
  const calls = [];
  const options = {
    now, origin: "https://closer.axtroai.com", site: "same-origin", key: "fake-only", fake: false,
    hold: async () => true, confirm: async () => true,
    send: async (url, init) => {
      calls.push({ url, ...init });
      return Response.json({ id: "00000000-0000-4000-8000-000000000000" });
    },
  };
  return { calls, options, deliver: createDelivery() };
}

test("sends plain text once to Axtro only after consent, with a receipt and opaque stable idempotency key", async () => {
  const { calls, options, deliver } = mock();
  assert.deepEqual(preferredDates(now), { min: "2026-12-18", max: "2027-02-15" });
  assert.equal(await deliver(form(), options), "booked");
  const [call] = calls;
  assert.equal(call.url, "https://api.resend.com/emails");
  const body = JSON.parse(call.body);
  assert.deepEqual(Object.keys(body).sort(), ["from", "subject", "text", "to"]);
  assert.deepEqual(body.to, ["fernando@axtroai.com"]);
  assert.match(body.subject, /Conversa com especialista/);
  assert.match(body.text, /Ligação com especialista/);
  assert.doesNotMatch(body.text, /proposta/i);
  assert.match(body.text, /Telefone: \+5511912345678/);
  assert.doesNotMatch(body.text, /Empresa:/);
  assert.match(body.text, /18\/12\/2026 · 10:00 \(Brasília\), 30 minutos/);
  assert.match(body.text, /Essencial/);
  assert.match(call.headers["Idempotency-Key"], /^closer-br\/[a-f0-9]{64}$/);
  assert.equal(await deliver(form(), options), "unavailable");
  assert.equal(calls.length, 1);
  await createDelivery()(form(), options);
  assert.equal(calls[1].headers["Idempotency-Key"], call.headers["Idempotency-Key"]);
});

test("information requests omit the date and never schedule anything", async () => {
  const { calls, options, deliver } = mock();
  assert.equal(await deliver(form({ intent: "info", date: undefined, period: undefined, plan: undefined }), options), "accepted");
  assert.match(JSON.parse(calls[0].body).text, /Solicita informações/);
  assert.ok(!calls[0].body.includes("Brasília"));
});

test("a chosen plan requests a proposal by email without scheduling or automatic billing", async () => {
  for (const plan of ["Essencial", "Comercial", "Equipe", "Sob medida"]) {
    const { calls, options, deliver } = mock();
    const proposal = { plan, intent: "info", date: undefined, period: undefined };
    assert.equal(await deliver(form({ ...proposal, consent: undefined }), options), "invalid");
    assert.equal(await deliver(form({ ...proposal, date: sample.date }), options), "invalid");
    assert.equal(await deliver(form({ ...proposal, plan: "Equipe\r\nCC: outra" }), options), "invalid");
    assert.equal(await deliver(form(proposal), options), "accepted");
    assert.equal(await deliver(form(proposal), options), "unavailable");
    assert.equal(calls.length, 1);
    const body = JSON.parse(calls[0].body);
    assert.deepEqual(body.to, ["fernando@axtroai.com"]);
    assert.equal(body.subject, "Closer Brasil · Pedido de proposta · " + plan);
    assert.ok(body.text.includes("Plano de interesse: " + plan));
    assert.match(body.text, /Solicita proposta por e-mail/);
    assert.doesNotMatch(body.text, /Preferência|Brasília|cobrança|agendad/i);
  }
});

test("rejects tampering, files, malformed fields, duplicate values, missing consent and honeypot", async () => {
  const { calls, options, deliver } = mock();
  for (const change of [
    { name: "A\r\nTo: visitor" }, { phone: undefined }, { phone: "+55" }, { phone: "11111111111" },
    { phone: "11922223333\nBcc: x" }, { phone: "phone: 1134567890" }, { company: "Empresa" },
    { intent: "info", date: undefined, period: undefined, phone: "11999999999" }, { name: "<script>" }, { company: "a".repeat(101) }, { company: "  " },
    { consent: undefined }, { consent: "true" }, { website: "bot" }, { website: undefined },
    { intent: "info" }, { email: "x@x" }, { email: "a..b@example.com" }, { plan: "Admin" },
    { name: new Blob(["fake"]) }, { message: "free" }, { tenant_id: "other" }, { to: "not-allowed@example.org" },
  ]) assert.equal(await deliver(form(change), options), "invalid");
  const duplicate = form();
  duplicate.append("email", "x@example.org");
  assert.equal(await deliver(duplicate, options), "invalid");
  assert.equal(await deliver({}, options), "invalid");
  assert.equal(calls.length, 0);
});

test("restricts test preferences to real dates on weekdays in Brasília in the next 60 days", async () => {
  const { calls, options, deliver } = mock();
  for (const date of ["2026-12-17", "2026-12-19", "2027-01-32", "2027-02-16", "2027-02-01T00:00", undefined]) {
    assert.equal(await deliver(form({ date }), options), "date");
  }
  assert.equal(await deliver(form({ period: "night" }), options), "date");
  assert.equal(calls.length, 0);
});

test("rejects missing and hostile origins, missing keys and fake mode without sending", async () => {
  const { calls, options, deliver } = mock();
  for (const change of [
    { origin: null }, { origin: "https://closer.axtroai.com.evil.example" }, { origin: "http://127.0.0.1:3102" },
    { site: null }, { site: "same-site" }, { key: undefined }, { key: " " }, { fake: true },
    { origin: "http://127.0.0.1:3102", key: "" },
  ]) assert.equal(await deliver(form(), { ...options, ...change }), "unavailable");
  assert.equal(calls.length, 0);
});

test("does not confirm malformed receipts, timeouts or provider errors", async () => {
  for (const send of [
    async () => Response.json({}), async () => Response.json({ id: "bad" }),
    async () => new Response("bad"), async () => new Response(null, { status: 503 }),
    async () => { throw Error("simulated timeout"); },
  ]) {
    const { options, deliver } = mock();
    assert.equal(await deliver(form(), { ...options, send }), "unavailable");
    const proposal = form({ intent: "info", date: undefined, period: undefined });
    assert.equal(await deliver(proposal, { ...options, send }), "unavailable");
  }
});

test("reserves limits before concurrent submissions and releases expired entries", async () => {
  const { calls, options, deliver } = mock();
  const results = await Promise.all([form(), form(), form({ period: "15:00" }), form({ email: "CLIENTE@example.org", plan: "Equipe" })]
    .map(data => deliver(data, options)));
  assert.deepEqual(results, ["booked", "unavailable", "booked", "unavailable"]);
  for (let i = 0; i < 25; i++) await deliver(form({ email: "visitor" + i + "@example.org" }), options);
  assert.equal(calls.length, 20);
  assert.equal(await deliver(form(), { ...options, now: new Date(+now + 3600000) }), "unavailable");
  assert.equal(await deliver(form({ plan: "Equipe" }), { ...options, now: new Date(+now + 3600000) }), "booked");
});

test("only a successful hold, notification and matching confirmation produce a booking", async () => {
  const { options, calls, deliver } = mock();
  let receipt;
  const hold = async (day, time, id) => {
    assert.equal(day, sample.date);
    assert.equal(time, "10:00");
    assert.match(id, /^[0-9a-f-]{36}$/);
    receipt = id;
    assert.equal(calls.length, 0);
    return true;
  };
  const confirm = async id => {
    assert.equal(calls.length, 1);
    assert.equal(id, receipt);
    return true;
  };
  assert.equal(await deliver(form(), { ...options, hold, confirm }), "booked");
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].body.includes(receipt));
});

test("occupied, failed, and ambiguous reservations never announce success", async () => {
  for (const [change, expected, emails] of [
    [{hold: async () => false}, "taken", 0],
    [{hold: async () => { throw Error(); }}, "unavailable", 0],
    [{confirm: async () => false}, "uncertain", 1],
    [{confirm: async () => { throw Error(); }}, "uncertain", 1],
  ]) {
    const { options, calls, deliver } = mock();
    assert.equal(await deliver(form(), { ...options, ...change }), expected);
    assert.equal(calls.length, emails);
  }
  const { options, deliver } = mock();
  let confirms = 0;
  assert.equal(await deliver(form(), { ...options, send: async () => Response.json({}),
    confirm: async () => { confirms++; return true; } }), "unavailable");
  assert.equal(confirms, 0);
});

test("only published half-hours and real working dates produce privacy-safe invitations", () => {
  for (const valid of slots.examples) assert.equal(validSlots(valid), true);
  for (const bad of [...slots.not.enum, null, {}, [1]]) assert.equal(validSlots(bad), false);
  for (const day of ["2026-12-25", "2027-01-01", "2026-12-19", "2027-02-29"]) assert.equal(workingDay(day), false);
  const invite = calendarFile(sample.date, "17:30", now);
  assert.match(invite, /DTSTART:20261218T203000Z\r\nDTEND:20261218T210000Z/);
  assert.ok(!invite.includes(sample.email) && !invite.includes(sample.phone));
  assert.throws(() => calendarFile(sample.date, "12:30", now));
});
