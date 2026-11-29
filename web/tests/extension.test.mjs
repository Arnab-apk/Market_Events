import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

test("the browser extension opens the research desk and preserves saved evidence links", async () => {
  const read = filename => readFileSync(new URL(`../../extension/${filename}`, import.meta.url), "utf8");
  const manifest = JSON.parse(read("manifest.json"));
  assert.equal(manifest.background, undefined);
  assert.match(read("popup.html"), /Open Investment Desk/);
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { style: {}, addEventListener() {}, setAttribute() {} });
      return elements.get(id);
    },
  };
  const context = vm.createContext({ document, URL, URLSearchParams, Date, AbortSignal, fetch: async () => ({
    ok: true,
    json: async () => ({
      runs: [{ run_id: "latest", article_id: "real", status: "completed", created_at: "2026-11-01T12:00:00Z",
        decision_time: "2026-11-01T11:00:00Z", mode: "live", assessment: { evidence_label: "mixed_evidence", evidence_score: .4, coverage: .8 } }],
      articles: [{ article_id: "real", text: "An example filing" }],
    }),
  }) });
  vm.runInContext(read("popup.js"), context);
  await vm.runInContext("showPreview(real)", context);
  assert.equal(new URL(elements.get("desk").href).searchParams.get("view"), "invest");
  assert.equal(new URL(elements.get("details").href).searchParams.get("run"), "latest");
  assert.equal(elements.get("story").textContent, "An example filing");
});
