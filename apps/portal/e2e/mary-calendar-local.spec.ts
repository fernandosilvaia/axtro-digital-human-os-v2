import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { test, expect } from "@playwright/test";

test("Billion CRM returns to the private calendar after login and never issues automatically", async ({page, baseURL}) => {
  expect(baseURL).toBe("http://localhost:3101");
  await page.route(/^https?:/, route => [baseURL, "http://127.0.0.1:58421"].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const fixture = parseEnv(readFileSync(new URL("../.env.e2e-local.local", import.meta.url), "utf8"));
  const time = new Date(Date.now() + 86400000).toISOString();
  const path = "/billion/mary?schema_version=2.0.0&starts_at=" + encodeURIComponent(time);
  await page.goto(path);
  await expect(page).toHaveURL(baseURL + "/login?mary_slot=" + encodeURIComponent(time));
  await page.fill('input[type="email"]', fixture.E2E_TENANT_ADMIN_EMAIL!);
  await page.fill('input[type="password"]', fixture.E2E_TENANT_ADMIN_PASSWORD!);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(baseURL + path, {timeout:30000});
  await expect(page.getByText(/Horário da Agenda/)).toBeVisible({timeout:12000});
  await expect(page.getByText(/Emissão indisponível/)).toBeVisible();
  await expect(page.getByRole("button", {name:"Gerar convite"})).toHaveCount(0);
  await page.goto(path + "&extra=reject");
  await expect(page.getByRole("alert").filter({hasText:"Horário inválido"})).toBeVisible();
});
