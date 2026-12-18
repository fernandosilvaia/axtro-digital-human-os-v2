import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const projectFile = new URL("../../../../artifacts/local/closer-pt/infisical-project-id", import.meta.url);
const projectFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The CLI can fetch siblings even for a named read. Reserve this folder for Lia.
export function readAnamKey(read = readFileSync, run = spawnSync) {
  let result;
  try {
    const project = read(projectFile, "utf8").trim();
    if (!projectFormat.test(project)) throw new Error();
    result = run("/opt/homebrew/bin/infisical", [
      "secrets", "get", "ANAM_API_KEY", "--plain", "--projectId", project,
      "--profile=axtro-closer-lia", "--domain=https://app.infisical.com",
      "--env=dev", "--path=/lia-anam", "--include-imports=false", "--expand=false",
      "--secret-overriding=false", "--silent", "--telemetry=false",
    ], {
      cwd: "/", env: { HOME: homedir(), PATH: "/usr/bin:/bin", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, maxBuffer: 4096,
    });
    if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout)) throw new Error();
    const key = result.stdout.toString("utf8").replace(/\r?\n$/, "");
    if (!/^[!-~]{16,2048}$/.test(key)) throw new Error();
    return key;
  } catch {
    throw new Error("Verifique a CLI, o perfil do Infisical e o acesso da Lia em Development.");
  } finally {
    if (Buffer.isBuffer(result?.stdout)) result.stdout.fill(0);
  }
}
