import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { promisify } from "node:util";

const ddl = readFileSync(new URL("../../database/supabase-only/0090_closer_specialist_slots.sql", import.meta.url), "utf8");
import { hours } from "../../apps/portal/src/app/contato/contract.ts";

test("specialist desk stores only a slot and opaque receipt behind RLS", () => {
  assert.match(ddl, /enable row level security/);
  assert.match(ddl, /from public, anon, authenticated, service_role/);
  assert.doesNotMatch(ddl, /email|phone|tenant_id|\bip\b|customer_name/i);
});

const run = promisify(execFile);
test("specialist calendar enforces isolation, one winner, expiry and immutable confirmation", { skip: process.env.CLOSER_TEST_POSTGRES !== "1" }, async t => {
  const name = "closer-schedule-" + randomUUID();
  await run("docker", ["run", "-d", "--rm", "--pull=never", "--name", name, "--network", "none",
    "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17", "-c", "listen_addresses="]);
  t.after(() => run("docker", ["stop", "-t", "1", name]));
  const sql = async statement => (await run("docker", ["exec", name, "psql", "-XAtq", "-U", "postgres",
    "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", statement], { timeout: 10000 })).stdout.trim();
  for (let i = 0; i < 60; i++) {
    const ready = await run("docker", ["exec", name, "cat", "/proc/1/comm"]).catch(() => null);
    if (ready?.stdout.trim() === "postgres" && await sql("select 1").catch(() => "") === "1") break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  await sql("create role anon; create role authenticated; create role service_role bypassrls; create schema app; grant usage on schema app to service_role;");
  await sql(ddl);

  const day = "(select d::date from generate_series(1,60) i cross join lateral (select (now() at time zone 'America/Sao_Paulo')::date + i as d) t where cardinality(public.portal_closer_schedule_service(d)) > 0 order by d limit 1)";
  const date = await sql("select " + day);
  const list = "select array_to_string(public.portal_closer_schedule_service('" + date + "'), ',')";
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const hold = (n, slot = "09:00") => `select public.portal_closer_hold_service('${date}', '${slot}','${id(n)}');`;
  const confirm = n => `select public.portal_closer_confirm_service('${id(n)}');`;
  const service = query => sql("set role service_role; " + query);
  for (const role of ["anon", "authenticated"]) {
    for (const query of [list, hold(1), confirm(1), "select * from app.closer_specialist_slots"]) {
      await assert.rejects(sql(`set role ${role}; ${query}`), /permission denied/);
    }
  }
  await assert.rejects(service("select * from app.closer_specialist_slots"), /permission denied/);
  assert.deepEqual((await service(list)).split(","), hours);
  assert.equal(await service("select cardinality(public.portal_closer_schedule_service(current_date + 65))"), "0");
  assert.equal(await service(hold(3, "12:00")), "f");
  assert.equal(await service(hold(3, "17:40")), "f");
  const race = await Promise.all([1,2].map(n => service("begin; " + hold(n) + "select pg_sleep(0.1); commit;")));
  assert.deepEqual(race.toSorted(), ["f","t"]);
  const winner = race.indexOf("t") + 1;
  assert.ok(!(await service(list)).includes("09:00"));
  assert.equal(await service(confirm(3)), "f");
  const age = "update app.closer_specialist_slots set held_at=now()-interval '4 minutes'";
  await sql(age);
  assert.equal(await service(confirm(winner)), "f");
  assert.equal(await service(hold(3)), "t");
  assert.equal(await service(confirm(winner)), "f");
  assert.equal(await service(confirm(3)), "t");
  assert.equal(await service(confirm(3)), "t");
  await sql(age);
  assert.equal(await service(hold(4)), "f");
  assert.ok(!(await service(list)).includes("09:00"));
});
