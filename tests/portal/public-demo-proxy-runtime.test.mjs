import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

import ts from "typescript";

import * as region from "../../apps/portal/src/lib/i18n/region.ts";

const source = await readFile(
  new URL("../../apps/portal/src/proxy.ts", import.meta.url),
  "utf8",
);

function loadProxy() {
  const calls = [];
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: "proxy.ts",
  }).outputText;
  const module = { exports: {} };
  const mocks = new Map([
    ["next/server", {
      NextResponse: {
        next() {
          return response({ boundary: "public" });
        },
        redirect(url, status) {
          return response({ boundary: "public", redirect: url.pathname + url.search, status });
        },
      },
    }],
    // O país vem de um cabeçalho de teste. A regra de idioma é a real.
    ["@/lib/i18n/geo", {
      visitorOrigin(headers) {
        return { country: headers.get("x-test-country") ?? undefined, unresolvedPublicAddress: false };
      },
    }],
    ["@/lib/i18n/region", region],
    ["@/lib/supabase/middleware", {
      async updateSession(request) {
        calls.push(request.nextUrl.pathname);
        return { boundary: "authenticated" };
      },
    }],
  ]);
  const wrapper = new vm.Script(`(function (require, module, exports) { ${compiled}\n})`);
  wrapper.runInNewContext()(
    (specifier) => {
      const resolved = mocks.get(specifier);
      if (resolved === undefined) throw new Error(`Unexpected proxy import: ${specifier}`);
      return resolved;
    },
    module,
    module.exports,
  );
  return { proxy: module.exports.proxy, calls };
}

function response(fields) {
  const cookies = [];
  return { ...fields, cookies: { set: (name, value, options) => cookies.push({ name, value, ...options }), all: cookies },
    headers: new Headers() };
}

const browser = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
function visit(path, { country, cookie, userAgent = browser } = {}) {
  const nextUrl = new URL("https://closer.axtroai.com" + path);
  nextUrl.clone = () => new URL(nextUrl.href);
  const headers = new Headers({ "user-agent": userAgent });
  if (country) headers.set("x-test-country", country);
  return { nextUrl, headers, cookies: { get: () => (cookie ? { value: cookie } : undefined) } };
}

test("proxy executes the public bypass only for the exact demo route tree", async () => {
  const { proxy, calls } = loadProxy();
  for (const pathname of ["/", "/demo", "/demo/guide"]) {
    const result = await proxy(visit(pathname));
    assert.equal(result.boundary, "public");
    assert.equal(result.redirect, undefined);
    assert.deepEqual(result.cookies.all, []);
  }
  assert.deepEqual(calls, []);

  for (const pathname of [
    "/dashboard",
    "/demolition",
    "/demo.evil",
    "/demographic",
    "/demo%2Fguide",
  ]) {
    assert.deepEqual(await proxy(visit(pathname)), { boundary: "authenticated" });
  }
  assert.deepEqual(calls, [
    "/dashboard",
    "/demolition",
    "/demo.evil",
    "/demographic",
    "/demo%2Fguide",
  ]);
});

test("proxy picks the home language by country and keeps localized public pages outside the session", async () => {
  const { proxy, calls } = loadProxy();
  const us = await proxy(visit("/?utm_source=ad", { country: "US" }));
  assert.deepEqual([us.redirect, us.status], ["/en?utm_source=ad", 307]);
  assert.equal(us.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(us.cookies.all, []);
  assert.equal((await proxy(visit("/", { country: "MX" }))).redirect, "/es");
  for (const request of [
    visit("/", { country: "BR" }),
    visit("/", { country: "US", cookie: "pt" }),
    visit("/", { country: "US", userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
    visit("/en", { country: "BR" }),
    visit("/es", { country: "US" }),
    visit("/en/pricing", { country: "BR" }),
    visit("/es/precios"),
    visit("/en/terms", { country: "BR" }),
    visit("/en/privacy"),
    visit("/es/terminos"),
    visit("/es/privacidad", { country: "US" }),
    visit("/en/opengraph-image"),
    visit("/demo", { country: "US" }),
  ]) {
    const result = await proxy(request);
    assert.equal(result.boundary, "public", request.nextUrl.pathname);
    assert.equal(result.redirect, undefined, request.nextUrl.pathname);
  }
  // A escolha no seletor grava a preferência e limpa o parâmetro da URL.
  const chosen = await proxy(visit("/es?lang=pt", { country: "MX" }));
  assert.equal(chosen.redirect, "/");
  assert.deepEqual(chosen.cookies.all.map(({ name, value, httpOnly, sameSite, secure, path }) =>
    ({ name, value, httpOnly, sameSite, secure, path })),
  [{ name: "closer_locale", value: "pt", httpOnly: true, sameSite: "lax", secure: true, path: "/" }]);
  const same = await proxy(visit("/en?lang=en", { country: "BR" }));
  assert.equal(same.redirect, "/en");
  assert.equal(same.cookies.all[0].value, "en");
  assert.deepEqual(calls, []);

  const guarded = ["/en/dashboard", "/es/login", "/en/pricing/extra", "/english", "/es%2Fprecios",
    "/en/terms/extra", "/es/privacy", "/en/privacidad", "/en%2Fprivacy"];
  for (const pathname of guarded) {
    assert.equal((await proxy(visit(pathname, { country: "US" }))).boundary, "authenticated", pathname);
  }
  assert.equal(calls.length, guarded.length);
});
