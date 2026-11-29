import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { acceptsLocalOrigin } from "../app/_lib/request-origin.ts";
import { LIVE_SCOPE } from "../app/_components/routes.ts";

const code = ts.transpileModule(readFileSync(new URL("../app/api/research/[...path]/route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function harness(publicSite) {
  const calls = [];
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    process: { env: publicSite ? { VERCEL: "1" } : {} },
    require: (name) => name.endsWith("/routes") ? { LIVE_SCOPE } : { acceptsLocalOrigin },
    fetch: async (url, options) => {
      calls.push({ url: url.href, method: options.method });
      return Response.json({ success: true });
    },
    URL, URLSearchParams, Response, AbortSignal, Boolean,
  });
  const origin = publicSite ? "https://desk.example" : "http://127.0.0.1:3000";
  const send = (method, endpoint) => {
    const nextUrl = new URL(`${origin}/api/research/${endpoint}?workspace=demo&universe=demo`);
    const request = new Request(nextUrl, {
      method, headers: { origin, host: nextUrl.host },
      ...(method === "GET" ? {} : { body: "{}" }),
    });
    return exports[method](Object.assign(request, { nextUrl }), { params: Promise.resolve({ path: endpoint.split("/") }) });
  };
  return { send, calls };
}

test("a public proxy refuses anonymous ledger writes even from the same origin", async () => {
  const { send, calls } = harness(true);
  for (const endpoint of ["import", "analyse", "sync/live", "outcomes", "analyse-news", "explain/run-id", "investment-demo", "investment/screen/other"]) {
    assert.equal((await send("POST", endpoint)).status, 403, endpoint);
  }
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    assert.equal((await send(method, "workspace")).status, 403, method);
  }
  assert.deepEqual(calls, []);
});

test("public read and compute routes remain available and use live data", async () => {
  const { send, calls } = harness(true);
  for (const endpoint of ["workspace", "case/id", "status", "global-news", "comparisons"]) {
    assert.equal((await send("GET", endpoint)).status, 200, endpoint);
  }
  for (const endpoint of ["investment/screen", "price-outlook"]) {
    assert.equal((await send("POST", endpoint)).status, 200, endpoint);
  }
  assert.equal((await send("GET", "cron/live-refresh")).status, 404);
  assert.ok(calls.some(({ url }) => url.endsWith("/api/status")));
  assert.ok(calls.filter(({ method }) => method === "POST").every(({ url }) => url.endsWith("?workspace=local&universe=live")));
  assert.ok(calls.find(({ url }) => url.includes("/case/id")).url.endsWith("?workspace=local&universe=live"));
});

test("local operator writes still work, while retired endpoints are absent", async () => {
  const { send, calls } = harness(false);
  assert.equal((await send("POST", "sync/live")).status, 200);
  assert.equal((await send("POST", "investment-demo")).status, 404);
  assert.equal(calls.length, 1);
});
