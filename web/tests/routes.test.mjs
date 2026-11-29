import assert from "node:assert/strict";
import test from "node:test";
import { TABS, VIEWS, normalizeQuery, normalizeView, researchHref } from "../app/_components/routes.ts";

test("the website has four research views and settings", () => {
  assert.deepEqual([...VIEWS], ["invest", "news", "analyse", "results", "settings"]);
  assert.deepEqual([...TABS.results], ["saved", "compare"]);
  assert.deepEqual([...TABS.settings], ["import", "connections", "glossary", "appearance"]);
});

test("retired views and unknown URLs land on Invest", () => {
  for (const view of [null, "home", "overview", "portfolio", "lab", "technicals", "toString"]) {
    assert.deepEqual(normalizeView(view, "backtest"), { view: "invest", tab: "" });
  }
});

test("old evidence links keep saved-run identifiers and cutoff parameters", () => {
  const source = new URLSearchParams("view=saved&workspace=demo&run=abc&cutoff=2026-01-12T12%3A00%3A00Z");
  const next = normalizeQuery(source);
  assert.deepEqual(Object.fromEntries(next), {
    view: "results", tab: "saved", workspace: "local", universe: "live", run: "abc", cutoff: "2026-01-12T12:00:00Z",
  });
  assert.equal(source.get("view"), "saved");
  assert.deepEqual(normalizeView("comparisons", null), { view: "results", tab: "compare" });
  assert.deepEqual(normalizeView("events", null), { view: "analyse", tab: "" });
  assert.deepEqual(normalizeView("connections", null), { view: "settings", tab: "connections" });
});

test("navigation cannot override the live workspace or universe", () => {
  const url = new URL(researchHref("analyse", { workspace: "demo", universe: "demo", cutoff: "requested" }), "https://test.invalid");
  assert.deepEqual(Object.fromEntries(url.searchParams), { workspace: "local", universe: "live", cutoff: "requested", view: "analyse" });
});
