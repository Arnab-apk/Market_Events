import type { Api, Article, Company, Run, Workspace } from "../_components/types";

type RuleValue = string | number;

export type InvestmentCheck = {
  rule: string;
  value: RuleValue | null;
  limit: RuleValue | RuleValue[] | null;
  passed: boolean;
  margin: number | null;
  reason?: string;
};

type ScreenRow = {
  company_id: string;
  instrument_id: string;
  run_id: string | null;
  passed: boolean;
  rank: number | null;
  score: number | null;
  checks: InvestmentCheck[];
};

type ScreenResult = {
  as_of: string;
  rules_version: string;
  shortlist: string[];
  rows: ScreenRow[];
  global_news?: GlobalNewsRanking;
  workflow?: { stages: AgentStage[] };
};

export type AgentStage = {
  key: string;
  name: string;
  status: "completed" | "skipped" | "unavailable";
  summary: string;
  elapsed_ms: number;
  counts: Record<string, number>;
};

type NewsRank = { base_rank: number; adjustment: number; ranking_score: number; exposure: string | null };
type GlobalNewsRanking = {
  version: string;
  archive_checked_at: string | null;
  feed_checked_at: string | null;
  events: { source: string; action: "hike" | "cut"; available_at: string; url: string }[];
  ranks: Record<string, NewsRank>;
};

export type InvestmentCandidate = {
  companyId: string;
  instrumentId: string;
  symbol: string;
  name: string;
  rank: number | null;
  shortlisted: boolean;
  passed: boolean;
  score: number | null;
  checks: InvestmentCheck[];
  runId: string | null;
  run: Run | null;
  article: Article | null;
  news?: NewsRank;
};

export type InvestmentDesk = {
  asOf: string;
  rulesVersion: string;
  provenance: string;
  candidates: InvestmentCandidate[];
  unassessed: Company[];
  marketNews?: GlobalNewsRanking;
  workflow?: { stages: AgentStage[] };
};

/** Join the cutoff-safe server decisions to their exact saved sources for inspection. */
export async function loadInvestmentDesk(api: Api, data: Workspace, asOf: string, includeNews = false): Promise<InvestmentDesk> {
  const screen = await api<ScreenResult>("investment/screen", { as_of: asOf, ...(includeNews ? { include_global_news: true } : {}) });
  const companies = new Map(data.companies.map(company => [company.instrument_id, company]));
  const runs = new Map(data.runs.map(run => [run.run_id, run]));
  const articles = new Map(data.articles.map(article => [article.article_id, article]));
  const selected = new Set(screen.shortlist);
  const assessed = new Set(screen.rows.map(row => row.instrument_id));
  const candidates = screen.rows.map(row => {
    const company = companies.get(row.instrument_id);
    const run = row.run_id ? runs.get(row.run_id) ?? null : null;
    const article = run ? articles.get(run.article_id) ?? null : null;
    return {
      companyId: row.company_id,
      instrumentId: row.instrument_id,
      symbol: company?.trading_symbol || row.instrument_id.split(":").at(-1) || row.instrument_id,
      name: company?.name ?? row.company_id,
      rank: row.rank,
      shortlisted: row.passed && selected.has(row.instrument_id),
      passed: row.passed,
      score: row.score,
      checks: row.checks,
      runId: row.run_id,
      run,
      article,
      news: screen.global_news?.ranks[row.instrument_id],
    };
  });
  return {
    asOf: screen.as_of,
    rulesVersion: screen.rules_version,
    provenance: data.provenance,
    candidates,
    unassessed: data.companies.filter(company => !assessed.has(company.instrument_id)),
    marketNews: screen.global_news,
    workflow: screen.workflow,
  };
}
