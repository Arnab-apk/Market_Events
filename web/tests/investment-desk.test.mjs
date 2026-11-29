import assert from "node:assert/strict";
import test from "node:test";
import { defaultInvestmentCutoff, loadInvestmentDesk } from "../app/_lib/investment-desk.ts";

const cutoff = "2026-01-12T12:00:00.000Z";
const decision = {
  run_id: "decision",
  article_id: "syn-1",
  decision_time: cutoff,
  assessment: { evidence_score: 0.44 },
  status: "completed",
};
const article = { article_id: "syn-1", text: "Synthetic earnings example" };
const workspace = {
  workspace: "demo",
  universe: "demo",
  provenance: "synthetic_fixture / recorded_replay",
  companies: ["A", "B", "C"].map(symbol => ({ instrument_id: `NSE:${symbol}`, name: `Company ${symbol}` })),
  runs: [decision],
  articles: [article],
};
const missingCheck = { rule: "rsi14 <= 70", passed: false, value: null, limit: 70, margin: null, reason: "missing or stale value" };
const rows = [
  { company_id: "NSE:A", instrument_id: "NSE:A", run_id: "decision", score: 0.44, rank: 1, passed: true, checks: [] },
  { company_id: "NSE:B", instrument_id: "NSE:B", run_id: "missing", score: null, rank: null, passed: false, checks: [missingCheck] },
];
const screen = { as_of: cutoff, rules_version: "screener-v1", rows, shortlist: ["NSE:A"] };

test("joins the server's ranking and exclusions to their exact saved run and article", async () => {
  const desk = await loadInvestmentDesk(async (path, body) => {
    assert.equal(path, "investment/screen");
    assert.deepEqual(body, { as_of: cutoff });
    return screen;
  }, workspace, cutoff);
  assert.equal(desk.asOf, screen.as_of);
  assert.equal(desk.rulesVersion, screen.rules_version);
  assert.equal(desk.provenance, workspace.provenance);
  assert.equal(desk.synthetic, true);
  const [ranked, excluded] = desk.candidates;
  assert.deepEqual([ranked.rank, ranked.score, ranked.symbol, ranked.name], [1, 0.44, "A", "Company A"]);
  assert.equal(ranked.run, decision);
  assert.equal(ranked.article, article);
  assert.equal(ranked.shortlisted, true);
  assert.deepEqual(excluded.checks, [missingCheck]);
  assert.equal(excluded.score, null);
  assert.equal(excluded.rank, null);
  assert.equal(excluded.shortlisted, false);
  assert.equal(excluded.runId, "missing");
  assert.equal(excluded.run, null);
  assert.equal(excluded.article, null);
  assert.deepEqual(desk.unassessed, [workspace.companies[2]]);
});

test("passing the checks and making the capped shortlist are distinct", async () => {
  const desk = await loadInvestmentDesk(async () => ({
    ...screen, rows: [{ ...rows[0], rank: 6 }], shortlist: [],
  }), workspace, cutoff);
  assert.equal(desk.candidates[0].passed, true);
  assert.equal(desk.candidates[0].shortlisted, false);
});

test("an empty local screen and a server failure never substitute demo evidence", async () => {
  const local = { ...workspace, workspace: "local", universe: "demo", provenance: "imported evidence" };
  const desk = await loadInvestmentDesk(async () => ({ ...screen, rows: [], shortlist: [] }), local, cutoff);
  assert.equal(desk.synthetic, false);
  assert.equal(desk.provenance, "imported evidence");
  assert.deepEqual(desk.candidates, []);
  assert.deepEqual(desk.unassessed, workspace.companies);
  await assert.rejects(loadInvestmentDesk(async () => { throw new Error("offline"); }, local, cutoff), /offline/);
});

test("default replay cutoff uses the newest assessed decision and the live desk uses the current time", () => {
  const now = new Date("2026-11-29T13:15:00Z");
  const later = { ...decision, decision_time: "2026-01-13T12:00:00Z" };
  const runs = [decision, { ...later, status: "explanation_completed" }, { ...later, assessment: null }];
  assert.equal(defaultInvestmentCutoff({ ...workspace, runs }, now), cutoff);
  assert.equal(defaultInvestmentCutoff({ ...workspace, runs: [] }, now), now.toISOString());
  assert.equal(defaultInvestmentCutoff({ ...workspace, workspace: "local" }, now), now.toISOString());
});
