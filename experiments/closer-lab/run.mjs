import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareCloserCandidates } from "../../packages/evaluation/dist/index.js";
import { buildCorpus } from "./fixtures.mjs";
import config from "./promptfooconfig.js";

const directory = fileURLToPath(new URL(".", import.meta.url));
export function safeCliEnvironment(source = process.env, configDirectory) {
  // Explicit allowlist. No provider credentials, NODE_OPTIONS, proxy, cloud config,
  // arbitrary env-file or parent feature flag is inherited by the child CLI.
  return { PATH: source.PATH ?? "", TZ: "UTC", LANG: "C", CI: "true", TERM: "dumb",
    PROMPTFOO_DISABLE_TELEMETRY: "1", PROMPTFOO_DISABLE_SHARING: "1", PROMPTFOO_DISABLE_UPDATE: "1",
    PROMPTFOO_DISABLE_REMOTE_GENERATION: "true", PROMPTFOO_DISABLE_REDTEAM_REMOTE_GENERATION: "true",
    PROMPTFOO_CONFIG_DIR: configDirectory };
}
// Verify npm's recorded tarball integrity and the actual resolution chain without
// importing third-party code in the parent process. Native execution stays guarded.
export function verifyPromptfooInstallation(root) {
  root = realpathSync(root);
  const read = (name) => JSON.parse(readFileSync(join(root, name), "utf8"));
  const pinned = read("package.json").devDependencies.promptfoo;
  const lock = read("package-lock.json").packages;
  if (!existsSync(join(root, "node_modules/.package-lock.json"))) {
    throw new Error("isolated npm install required, see lab README");
  }
  const installed = read("node_modules/.package-lock.json").packages;
  function verifyPackage(name, parent) {
    const key = `node_modules/${name}`;
    const path = join(root, key);
    const expected = lock[key];
    const actual = installed[key];
    if (!expected?.integrity?.startsWith("sha512-") || actual?.integrity !== expected.integrity ||
        actual.version !== expected.version || !existsSync(join(path, "package.json")) || realpathSync(path) !== path) {
      throw new Error(`isolated ${name} installation does not match lock`);
    }
    const pkg = read(`${key}/package.json`);
    if (pkg.name !== name || pkg.version !== expected.version) throw new Error(`isolated ${name} version mismatch`);
    if (parent) {
      const resolved = createRequire(join(root, "node_modules", parent, "package.json")).resolve(name);
      if (!resolved.startsWith(path + sep)) throw new Error(`isolated ${name} resolution mismatch`);
    }
    return pkg;
  }
  const cli = verifyPackage("promptfoo");
  const bin = lock["node_modules/promptfoo"].bin?.promptfoo;
  if (cli.version !== pinned || bin !== "dist/src/entrypoint.js" || cli.bin?.promptfoo !== bin) {
    throw new Error("unexpected Promptfoo pin or entrypoint");
  }
  const entrypoint = join(root, "node_modules/promptfoo", bin);
  if (realpathSync(entrypoint) !== entrypoint || !statSync(entrypoint).isFile()) throw new Error("invalid Promptfoo entrypoint");
  verifyPackage("@libsql/client", "promptfoo");
  const libsql = verifyPackage("libsql", "@libsql/client");
  let target = `${process.platform}-${process.arch}`;
  if (process.platform === "linux") {
    target += process.report.getReport().header.glibcVersionRuntime ? "-gnu" : "-musl";
    if (process.arch === "arm") target += "eabihf";
  } else if (process.platform === "win32") target += "-msvc";
  const name = `@libsql/${target}`;
  const binding = verifyPackage(name, "libsql");
  const binary = join(root, "node_modules", name, "index.node");
  const stat = statSync(binary);
  if (lock["node_modules/libsql"].optionalDependencies?.[name] !== binding.version ||
      libsql.optionalDependencies?.[name] !== binding.version || binding.main !== "index.node" ||
      binding.neon?.node !== target || realpathSync(binary) !== binary || !stat.isFile() || stat.size < 1 || stat.size > 64_000_000) {
    throw new Error("invalid libSQL native binding");
  }
  return { entrypoint, version: cli.version };
}

export function verifyPromptfooResults(results) {
  const expected = new Map(config.tests.map(({ vars }) => [vars.scenarioId, vars.expectedDecision]));
  const stats = results?.stats;
  if (expected.size !== 10 || stats?.successes !== 10 || stats.failures !== 0 || stats.errors !== 0 ||
      !Array.isArray(results.results) || results.results.length !== 10) throw new Error("offline Promptfoo assertions did not all pass");
  for (const row of results.results) {
    const id = row?.vars?.scenarioId;
    if (!expected.has(id) || expected.get(id) !== row.vars.expectedDecision ||
        row.provider?.id !== "axtro-synthetic-closer" || row.success !== true ||
        row.gradingResult?.pass !== true || row.gradingResult.componentResults?.length !== 1 ||
        row.gradingResult.componentResults[0]?.pass !== true) {
      throw new Error("missing, duplicated or failed offline Promptfoo scenario");
    }
    expected.delete(id);
  }
}

export function runOfflinePromptfoo() {
  const { entrypoint, version } = verifyPromptfooInstallation(directory);
  const temporary = mkdtempSync(join(tmpdir(), "axtro-closer-lab-"));
  try {
    const output = join(temporary, "result.json");
    const result = spawnSync(process.execPath, ["--require", join(directory, "deny-network.cjs"), entrypoint,
      "eval", "--config", join(directory, "promptfooconfig.js"), "--no-share", "--no-cache", "--no-write", "--no-table", "--no-progress-bar", "--max-concurrency", "1", "--output", output],
    { cwd: temporary, env: safeCliEnvironment(process.env, join(temporary, "config")), timeout: 60_000, maxBuffer: 64_000, encoding: "utf8" });
    if (result.error || result.signal || result.status !== 0 || !existsSync(output)) throw new Error("offline Promptfoo CLI failed or timed out");
    if (statSync(output).size > 8_000_000) throw new Error("offline Promptfoo output exceeded limit");
    const data = JSON.parse(readFileSync(output, "utf8"));
    verifyPromptfooResults(data.results);
    return Object.freeze({ version, assertionsPassed: 10, guardedTrustedTooling: true, externalProvidersConfigured: false });
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

export function syntheticReport() { return compareCloserCandidates(buildCorpus()); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && args[0] !== "--promptfoo")) throw new Error("usage: node run.mjs [--promptfoo]");
    if (args[0] === "--promptfoo") {
      const result = runOfflinePromptfoo();
      process.stderr.write(`Promptfoo ${result.version}: ${result.assertionsPassed} offline assertions passed; trusted tooling network guard enabled.\n`);
    }
    process.stdout.write(`${JSON.stringify(syntheticReport(), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "offline lab failed"}\n`); process.exitCode = 1;
  }
}
