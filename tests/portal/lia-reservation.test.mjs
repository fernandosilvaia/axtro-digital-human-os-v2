import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const ddl = readFileSync(new URL("../../database/supabase-only/0089_lia_hero.sql", import.meta.url), "utf8");
const { examples: [consent] } = JSON.parse(readFileSync(
  new URL("../../apps/portal/src/lib/lia/consent.schema.json", import.meta.url), "utf8"));

test("the public Lia allocation is non-renewing, private to the RPC and scoped to both consents", () => {
  assert.ok(ddl.includes(`p_version is distinct from '${consent.version}'`));
  assert.match(ddl, /ai_disclosure boolean not null check \(ai_disclosure\)/);
  assert.match(ddl, /voice_to_anam boolean not null check \(voice_to_anam\)/);
  assert.match(ddl, /enable row level security/);
  assert.match(ddl, /revoke all on table app.lia_hero_reservations from public, anon, authenticated, service_role;/);
  assert.match(ddl, /slot smallint primary key check \(slot between 1 and 20\)/);
  assert.match(ddl, /request_id uuid not null unique/);
  assert.match(ddl, /accepted_at - interval '260 seconds'/);
  assert.doesNotMatch(ddl, /tenant_id|\bip\b|transcript|update |delete |truncate /i);
});

// Opt in with AXTRO_LIA_PG_BIN=/path/to/postgresql17/bin. No existing server,
// database URL, user configuration, provider or TCP socket is involved.
const bin = process.env.AXTRO_LIA_PG_BIN;
test("Lia enforces grants, one winner, cooldown, single-use and the lifetime cap", { skip: !bin }, async t => {
  const dir = mkdtempSync("/tmp/lia-pg-");
  const data = join(dir, "data");
  const run = (name, args) => promisify(execFile)(join(bin, name), args, {
    env: { HOME: dir, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C", PATH: "/usr/bin:/bin" }, timeout: 30000,
  });
  const sql = async statement => (await run("psql", [
    "-XAtq", "-h", dir, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", statement,
  ])).stdout.trim();
  let started = false;
  t.after(async () => {
    if (started) await run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  await run("initdb", ["--no-locale", "--encoding=UTF8", "-U", "postgres", "-A", "trust", "-D", data,
    "--set", "shared_memory_type=mmap", "--set", "dynamic_shared_memory_type=mmap"]);
  await run("pg_ctl", ["-D", data, "-l", join(dir, "pg.log"), "-o", `-h '' -k ${dir}`, "-w", "start"]);
  started = true;
  await sql("create role anon; create role authenticated; create role service_role bypassrls; create schema app; grant usage on schema app to service_role;");
  await sql(ddl);
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const reserve = (key, version = consent.version) =>
    `select public.portal_reserve_lia_hero_service('${key}', '${version}');`;
  const call = (key, version) => sql("set role service_role; " + reserve(key, version));
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(sql(`set role ${role}; ${reserve(id(1))}`), /permission denied/);
  }
  await assert.rejects(sql("set role service_role; delete from app.lia_hero_reservations;"), /permission denied/);
  assert.equal(await call(id(1), "obsolete"), "f");
  assert.equal(await call(id(1).replace("4000", "7000")), "f");
  assert.equal(await call(id(1).replace("8000", "0000")), "f");
  const race = await Promise.all([1, 2].map(n =>
    sql(`begin; set role service_role; ${reserve(id(n))} select pg_sleep(0.15); commit;`)));
  assert.deepEqual(race.toSorted(), ["f", "t"]);
  const winner = id(race.indexOf("t") + 1);
  assert.equal(await sql("select request_id, consent_version, ai_disclosure, voice_to_anam from app.lia_hero_reservations;"),
    `${winner}|${consent.version}|t|t`);
  assert.equal(await call(id(3)), "f");
  // Only the test owner advances the age of the receipt to avoid real waits.
  const advance = "update app.lia_hero_reservations set reserved_at = reserved_at - interval '261 seconds';";
  await sql(advance);
  assert.equal(await call(winner), "f");
  for (let n = 3; n <= 21; n++) {
    assert.equal(await sql(`begin; set local role service_role; ${reserve(id(n))} reset role; ${advance} commit;`), "t");
  }
  assert.equal(await call(id(22)), "f");
  assert.equal(await sql("select count(*) from app.lia_hero_reservations;"), "20");
});
