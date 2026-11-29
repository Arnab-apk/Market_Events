import assert from "node:assert/strict";
import test from "node:test";
import { matchesNewsInterests, sanitizeNewsInterests, STOCK_INTERESTS } from "../app/_lib/news-interests.ts";

test("saved interest options are valid, deduplicated and in display order", () => {
  assert.deepEqual(sanitizeNewsInterests(["aviation", "unknown", "energy", "aviation", null]), ["energy", "aviation"]);
  for (const bad of ["energy", { energy: true }, null, [42, "constructor"]]) {
    assert.deepEqual(sanitizeNewsInterests(bad), []);
  }
  assert.equal(new Set(STOCK_INTERESTS.map(option => option.id)).size, STOCK_INTERESTS.length);
});

test("energy sees a relevant topic, explicit ticker and topic exposure", () => {
  assert.ok(matchesNewsInterests({ topic: "energy" }, ["energy"]));
  assert.ok(matchesNewsInterests({ topic: "trade", mentioned: ["nse:bpcl"] }, ["energy"], ["NIFTY50"]));
  assert.ok(matchesNewsInterests({ topic: "trade" }, ["energy"], ["RELIANCE"]));
  assert.equal(matchesNewsInterests({ topic: "rates" }, ["energy"], ["NIFTYBANK", "NIFTY50"]), false);
  assert.equal(matchesNewsInterests({ topic: "trade", mentioned: ["RELIANCEPOWER"] }, ["energy"]), false);
});

test("multiple interests form a union and no preference includes all headlines", () => {
  const choices = ["technology", "aviation"];
  assert.ok(matchesNewsInterests({ topic: "equities", mentioned: ["TCS"] }, choices));
  assert.ok(matchesNewsInterests({ topic: "currency" }, choices, ["INDIGO"]));
  assert.equal(matchesNewsInterests({ topic: "rates" }, choices, ["NIFTYBANK"]), false);
  assert.ok(matchesNewsInterests({ topic: "rates" }, [], ["NIFTYBANK"]));
});

test("broad market can follow the market index without accepting every sector story", () => {
  assert.ok(matchesNewsInterests({ topic: "trade" }, ["broad-market"], ["NIFTY50"]));
  assert.equal(matchesNewsInterests({ topic: "energy" }, ["broad-market"], ["ONGC"]), false);
});
