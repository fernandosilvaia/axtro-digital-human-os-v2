import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {calendarAdmin, calendarReturn, readMarySlot} from "../../apps/portal/src/lib/closers/mary-calendar.ts";

const fixture = kind => JSON.parse(readFileSync(new URL("../../contracts/examples/" + kind + "/mary_calendar_slot.json", import.meta.url)));
const now = Date.parse("2026-12-12T15:00:00.000Z");
test("CRM login returns only to a fixed route with a bounded UTC slot", () => {
  const slot = fixture("valid");
  assert.deepEqual(readMarySlot(slot, now), slot);
  assert.equal(readMarySlot(fixture("invalid"), now), null);
  assert.equal(readMarySlot({...slot, schema_version: "3"}, now), null);
  assert.equal(calendarReturn(slot.starts_at, now), "/billion/mary?schema_version=2.0.0&starts_at=2026-12-17T17%3A30%3A00.000Z");
  for (const starts_at of [null, [slot.starts_at], {}, "https://example.invalid", "//host", slot.starts_at + "&next=/",
    "2026-12-12T15:00:00.000Z", "2027-01-12T15:01:00.000Z", "2026-12-26T24:00:00.000Z"]) {
    assert.equal(readMarySlot({...slot, starts_at}, now), null);
    assert.equal(calendarReturn(starts_at, now), "/dashboard");
  }
});
test("Calendar is scoped to the provisioned Billion administrator", () => {
  const admin = {provisioned:true, role:"tenant_admin", tenant:{id:"billion"}};
  assert.equal(calendarAdmin(admin,"billion"),true);
  assert.equal(calendarAdmin(admin),false);
  for (const change of [{role:"tenant_operator"}, {tenant:{id:"different"}}, {tenant:null}, {provisioned:false}]) {
    assert.equal(calendarAdmin({...admin,...change},"billion"),false);
  }
});

test("Mary test returns only to the private page and never redirects to user input",async()=>{
  const {maryLoginReturn} = await import("../../apps/portal/src/lib/closers/mary-calendar.ts");
  assert.equal(maryLoginReturn("1",null),"/billion/mary/teste");
  for(const value of ["//evil.invalid", "https://evil.invalid", "1?next=evil", ["1"], null]) {
    assert.equal(maryLoginReturn(value,null),"/dashboard");
  }
  assert.equal(maryLoginReturn("1","bad"),"/dashboard");
});
