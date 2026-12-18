// Run after the Portal production build. No credentials on disk or in argv.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readAnamKey } from "./infisical.mjs";

const cwd = fileURLToPath(new URL("../../../../apps/portal/", import.meta.url));
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3192"], {
  cwd, stdio: "inherit",
  env: {
    HOME: process.env.HOME, PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    LIA_HERO_MODE: "private", LIA_DEV_KEY: readAnamKey(), CLOSER_LIA_ANAM_API_KEY: "",
    PORTAL_PUBLIC_URL: "", PORTAL_FAKE_PROVIDERS: "", SUPABASE_SERVICE_ROLE_KEY: "",
    NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    TAVUS_API_KEY: "", OPENROUTER_API_KEY: "", RESEND_API_KEY: "", RECALL_API_KEY: "", STRIPE_SECRET_KEY: "",
  },
});
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill(signal));
child.on("exit", code => { process.exitCode = code ?? 0; });
