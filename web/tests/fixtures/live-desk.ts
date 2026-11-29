import { expect, type Page } from "@playwright/test";

export const decisionTime = "2026-11-27T10:03:00Z";
export const latestBar = "2026-11-27T10:00:00Z";
export const now = "2026-11-28T11:00:00Z";

const companies = [
  { instrument_id: "NSE:ASIANPAINT", trading_symbol: "ASIANPAINT", name: "Asian Paints", latest_close: 2590.10, latest_change: -0.002 },
  { instrument_id: "NSE:PIDILITIND", trading_symbol: "PIDILITIND", name: "Pidilite Industries", latest_close: 1479.45, latest_change: 0.013 },
  { instrument_id: "NSE:RELIANCE", trading_symbol: "RELIANCE", name: "Reliance Industries", latest_close: 1569.25 },
].map(company => ({ ...company, bars: 34, research_bars: 0, start: "2026-09-30T10:00:00Z", end: latestBar }));

const articles = [
  {
    article_id: "LIVE:NEWS:older",
    text: "Asian Paints announces a distribution expansion.",
    source_url: "https://example.test/asian-paints",
    published_at: "2026-11-26T07:30:00Z",
    first_seen_at: "2026-11-26T08:05:00Z",
  },
  {
    article_id: "LIVE:NEWS:selected",
    text: "Pidilite Industries announces a new supply contract.",
    source_url: "https://example.test/pidilite",
    published_at: "2026-11-27T05:45:00Z",
    first_seen_at: "2026-11-27T06:00:00Z",
  },
  {
    article_id: "LIVE:NEWS:later",
    text: "This article was published after the requested cutoff.",
    source_url: "https://example.test/later",
    published_at: "2026-11-28T16:45:00Z",
    first_seen_at: "2026-11-28T17:00:00Z",
  },
];
const runs = companies.slice(0, 2).map((company, index) => ({
  run_id: `case-${company.trading_symbol.toLowerCase()}`, article_id: articles[index].article_id, mode: "live",
  policy: "slm_delegate", status: "completed", decision_time: decisionTime, created_at: decisionTime,
  error: null, latency_ms: 443, stage_durations_ms: { extraction: 350 }, plain_summary: "Price and event features support this evidence.",
  extraction: { company_id: company.instrument_id, event_type: "contract", direction: "positive", source_spans: [articles[index].text], validation_status: "validated" },
  assessment: { direction: "positive", evidence_score: index ? 0.42 : 0.58, coverage: 0.88, explanation: "Coverage is adequate.", conflicts: [], abstention_reasons: [], inputs: { components: { equity: 0.5 }, rules: { threshold: 0.15, minimum_coverage: 0.6 } } },
  features: { values: { equity: 0.5 }, missing: [], stale: [], observation_ids: [`obs-${company.trading_symbol}`] },
  calls: [{ task: "extraction", model: "sarvam-m", provider: "sarvam", status: "completed", input_tokens: 115, output_tokens: 42, latency_ms: 350, error: null, mode: "live" }],
}));

const stages = [
  { key: "evidence", name: "Evidence agent", status: "completed", summary: "Selected eligible saved assessments.", counts: { assessments: 2 }, elapsed_ms: 1 },
  { key: "market", name: "Market data agent", status: "completed", summary: "Resolved point-in-time features.", counts: { companies: 3 }, elapsed_ms: 6 },
  { key: "policy", name: "Global policy agent", status: "skipped", summary: "Policy adjustment is off.", counts: {}, elapsed_ms: 0 },
  { key: "ranking", name: "Ranking agent", status: "completed", summary: "Applied the active screening rules.", counts: { shortlist: 2 }, elapsed_ms: 1 },
];

export const scope = { workspace: "local", universe: "live" };

export async function mockLiveDesk(page: Page, options: { stale?: boolean; empty?: boolean; failCase?: boolean; refresh?: boolean } = {}) {
  await page.clock.setFixedTime(new Date(options.stale ? "2026-11-28T12:00:01Z" : now));
  const workspace = {
    ...scope, mode: "live", provenance: "imported evidence", exists: true, outcomes: [],
    articles: options.empty ? [] : articles, runs: options.empty ? [] : runs,
    companies: options.empty ? companies.map(company => ({ ...company, latest_close: null, latest_change: null, bars: 0 })) : companies,
    observations_count: options.empty ? 0 : 102,
    readiness: [{ capability: "market_history", configured: true, ready: true, name: "Upstox", reason: "Configured" }],
  };
  let caseAttempts = 0;
  await page.route("**/api/research/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.searchParams.get("workspace")).toBe("local");
    expect(url.searchParams.get("universe")).toBe("live");
    const endpoint = url.pathname.split("/api/research/")[1];
    if (endpoint === "status") return route.fulfill({ json: { latest_bars: options.empty ? {} : { "LIVE:NSE:ASIANPAINT": latestBar } } });
    if (endpoint === "workspace") return route.fulfill({ json: workspace });
    if (endpoint === "investment/screen") {
      const input = request.postDataJSON() as { as_of: string; include_global_news?: boolean };
      const eligible = !options.empty && Date.parse(input.as_of) >= Date.parse(decisionTime);
      return route.fulfill({ json: {
        as_of: input.as_of, rules_version: "screener-v2", shortlist: eligible ? runs.map(run => run.extraction.company_id) : [],
        rows: eligible ? runs.map((run, index) => ({
          company_id: run.extraction.company_id, instrument_id: run.extraction.company_id, run_id: run.run_id,
          passed: true, rank: index + 1, score: run.assessment.evidence_score,
          checks: [{ rule: "evidence_score >= 0.15", value: run.assessment.evidence_score, limit: 0.15, margin: 0.27, passed: true }],
        })) : [],
        workflow: { stages },
      } });
    }
    if (endpoint === "price-outlook") return route.fulfill({ json: { horizon: 5, model: "historical-median", rows: [] } });
    if (endpoint === "analyse") {
      expect(request.postDataJSON()).toMatchObject({ mode: "live" });
      return route.fulfill({ json: runs[1] });
    }
    if (endpoint === "sync/live" && options.refresh) return route.fulfill({ json: {
      observations_added: 1, articles_added: 0, network_requests: 2, decision_time: decisionTime, article_ids: [],
      errors: [{ instrument_id: "NSE:PIDILITIND", message: "HTTP 429 while fetching daily candles" }], warnings: [],
    } });
    if (endpoint.startsWith("case/")) {
      if (options.failCase && caseAttempts++ === 0) return route.fulfill({ status: 503, json: { detail: "Case temporarily unavailable" } });
      const run = runs.find(row => row.run_id === decodeURIComponent(endpoint.slice(5)));
      if (run) return route.fulfill({ json: {
        run, article: articles.find(article => article.article_id === run.article_id), outcome: null,
        observations: [{ observation_id: run.features.observation_ids[0], instrument_id: run.extraction.company_id,
          market_family: "equity", available_at: latestBar, close: 1479.45, currency: "INR", unit: "share" }],
        missing_observation_ids: [],
      } });
    }
    return route.fulfill({ status: 404, json: { detail: "No configured response for this test" } });
  });
}
