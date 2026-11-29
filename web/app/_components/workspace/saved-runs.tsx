"use client";

import { CheckCircle2, Play } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Empty, JsonView, type PanelProps, Status } from "../research-app";
import { StatTile, VerdictPill, verdictOf } from "../simple-ui";
import { type Outcome, type Run, format, human, policyLabel, signedPercent, signedScore, wholePercent } from "../types";
import { Term, Time } from "../ui";
import { RefreshSchedule } from "../data-status";
import { ErrorMessage, Loading, useAction } from "./panel-feedback";
import { byNewest, companyName, companyOf, storyHeadline } from "./research-records";
import { VerdictCard } from "./verdict-card";

function OutcomeCard({ outcome, assessed, href, readOnly }: { outcome: Outcome | null; assessed: boolean; href: PanelProps["href"]; readOnly: boolean }) {
  if (!assessed) return <div className="outcome-card"><h3>No outcome to measure</h3><p className="muted">This run has no verdict, so there’s nothing to check against later prices.</p></div>;
  if (!outcome) return <div className="outcome-card"><h3><Term name="Later outcome" /> · checked separately</h3><p className="muted">Not evaluated yet. Outcomes use prices <em>after</em> the decision time and never change the saved verdict.</p></div>;
  if (outcome.status === "pending") return <div className="outcome-card"><h3>Waiting for five later trading days</h3><p className="muted">{readOnly ? <RefreshSchedule /> : "Import more prices after the decision time and evaluate again."}</p>{!readOnly && <Link className="button secondary" href={href("settings", { tab: "import" })}>Import prices</Link>}</div>;
  return <div className="outcome-card"><div className="card-head"><h3><Term name="Later outcome" /> · checked separately from the verdict</h3><Status value={outcome.status} /></div>
    {outcome.status === "completed" && <div className="stat-grid">
      <StatTile label={<Term name="Entry → exit" />} value={`${format(outcome.entry_price)} → ${format(outcome.exit_price)}`} detail={<><Time value={outcome.entry_time} /> → <Time value={outcome.exit_time} /></>} />
      <StatTile label={<Term name="Gross / Net return">Net return</Term>} value={signedPercent(outcome.net_return)} detail={`Gross ${signedPercent(outcome.gross_return)}`} />
      <StatTile label={<Term name="Benchmark return (outcome)">Benchmark return</Term>} value={signedPercent(outcome.benchmark_return)} detail="Same sessions" />
      <StatTile label={<Term name="Excess return (outcome)">Excess return</Term>} value={signedPercent(outcome.excess_return)} detail={<><Term name="Outcome label" />: {outcome.label ? human(outcome.label) : "—"}</>} />
    </div>}
    <p className="muted small">{outcome.reason}</p></div>;
}

type Case = { run: Run; article: { text: string; source_url: string } | null; outcome: Record<string, unknown> | null; observations: Record<string, unknown>[]; missing_observation_ids: string[] };

export function SavedPanel(props: PanelProps) {
  const parameters = useSearchParams();
  const wantedArticle = parameters.get("article");
  const wantedRun = parameters.get("run");
  return <SavedRuns key={JSON.stringify([wantedArticle, wantedRun])} {...props} wantedArticle={wantedArticle} wantedRun={wantedRun} />;
}

function SavedRuns({ api, data, refresh, href, readOnly, wantedArticle, wantedRun }: PanelProps & { wantedArticle: string | null; wantedRun: string | null }) {
  const ordered = useMemo(() => data.runs.slice().sort(byNewest), [data.runs]);
  const initial = wantedRun || ordered.find(run => run.status === "completed" && (!wantedArticle || run.article_id === wantedArticle))?.run_id || ordered.find(run => run.status === "completed")?.run_id || ordered[0]?.run_id || "";
  const [identifier, setIdentifier] = useState(initial);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<{ id: string; value: Case } | null>(null);
  const [explained, setExplained] = useState<{ id: string; text: string } | null>(null);
  const result = loaded?.id === identifier ? loaded.value : null;
  const setResult = (value: Case) => setLoaded({ id: value.run.run_id, value });
  const explanation = explained?.id === identifier ? explained.text : "";
  const action = useAction();
  const { execute } = action;
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!identifier) return;
    let active = true;
    void execute(async () => { const next = await api<Case>(`case/${encodeURIComponent(identifier)}`);
      if (next.run.run_id !== identifier) throw new Error("The research service returned a different run.");
      if (active) { setLoaded({ id: identifier, value: next }); } });
    return () => { active = false; };
    // execute is recreated each render; the case only reloads when the selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identifier, api, retry]);
  const run = result?.run;
  const describe = (each: Run) => {
    const item = data.articles.find(row => row.article_id === each.article_id);
    return { company: each.extraction?.company_id ? companyName(data, each.extraction.company_id) : companyOf(data, item)?.name ?? "—", story: item ? storyHeadline(item) : each.article_id };
  };
  const rows = ordered.filter(each => { if (!query) return true; const text = describe(each); return `${text.company} ${text.story} ${policyLabel(each.policy)} ${each.article_id}`.toLowerCase().includes(query.toLowerCase()); });
  if (!wantedRun && !data.runs.length) return <section className="card flow"><Empty title="No saved runs yet" description={readOnly ? <RefreshSchedule /> : "Analyse a story first. Every run is saved here with its sources, numbers and audit trail."} action={!readOnly && <Link className="button primary" href={href("analyse")}>Analyse a story</Link>} /></section>;
  return <>
    {wantedRun ? <div className="actions"><Link className="button secondary" href={href("results", { tab: "saved" })}>Browse saved runs</Link></div> : <section className="card flow">
      <div className="card-head"><h2>Saved runs <span className="muted">({data.runs.length})</span></h2><label className="field inline">Search<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Company, story or method" /></label></div>
      <div className="table-scroll tall" role="region" aria-label="Saved analysis table" tabIndex={0}><table className="runs-table"><thead><tr><th scope="col">Company</th><th scope="col">Story</th><th scope="col">Cutoff</th><th scope="col">Method</th><th scope="col"><Term name="Evidence label">Verdict</Term></th><th scope="col">Score</th><th scope="col">Coverage</th><th scope="col"><Term name="Later outcome">Outcome</Term></th></tr></thead>
        <tbody>{rows.map(each => { const text = describe(each); const outcome = data.outcomes.find(row => row.run_id === each.run_id); const selected = each.run_id === identifier; return <tr key={each.run_id} className={selected ? "is-selected" : undefined}>
          <td>{text.company}</td>
          <td><button type="button" className="row-button" aria-pressed={selected} disabled={action.busy && selected} onClick={() => setIdentifier(each.run_id)}>{text.story}</button></td>
          <td><Time value={each.decision_time} /></td>
          <td>{policyLabel(each.policy)}</td>
          <td><VerdictPill verdict={verdictOf(each)} /></td>
          <td className="numeric">{signedScore(each.assessment?.evidence_score)}</td>
          <td className="numeric">{wholePercent(each.assessment?.coverage)}</td>
          <td className="numeric">{outcome?.status === "completed" ? `${(outcome.net_return ?? 0) >= 0 ? "▲" : "▼"} ${signedPercent(outcome.net_return)}` : outcome ? human(outcome.status) : "—"}</td>
        </tr>; })}{!rows.length && <tr><td colSpan={8} className="muted">No saved runs match this search.</td></tr>}</tbody></table></div>
      <p className="muted small">Pick a story to open its verdict. Reading a saved run never calls a model.</p>
    </section>}
    <ErrorMessage message={action.error} />
    {action.error && !result && identifier && <button type="button" className="button secondary" onClick={() => setRetry(value => value + 1)}>Retry saved run</button>}
    {action.busy && !result && <Loading text="Opening the saved run…" />}
    {result && run && <VerdictCard run={run} data={data} href={href} auditOpen inResults snapshot={{ value: result, name: `case-${run.run_id}.json`, label: "Download snapshot" }}>
      {wantedRun && <p className="muted">Story <strong>{describe(run).story}</strong></p>}
      {result.article && <details className="fold"><summary>Original article</summary><blockquote className="source-text">{result.article.text}</blockquote></details>}
      <OutcomeCard outcome={result.outcome as Outcome | null} assessed={Boolean(run.assessment)} href={href} readOnly={readOnly} />
      {!readOnly && !result.outcome && run.assessment && <div className="actions"><button type="button" className="button secondary" disabled={action.busy} onClick={() => { void action.execute(async () => { await api("outcomes", {}); await refresh(); setResult(await api<Case>(`case/${encodeURIComponent(run.run_id)}`)); }); }}><CheckCircle2 size={15} aria-hidden="true" />Evaluate later outcomes</button><p className="muted small">Uses only sessions after the decision time. The saved verdict stays unchanged.</p></div>}
      <JsonView value={{ observations: result.observations, missing_observation_ids: result.missing_observation_ids, outcome: result.outcome }} title="Original price observations and outcome record (JSON)" />
      {!readOnly && <div className="explain"><div><h3>Optional explanation</h3><p className="muted small">Creates a separate linked model trace. The original verdict stays unchanged.</p></div><button type="button" className="button secondary" disabled={action.busy || !run.assessment} onClick={() => { void action.execute(async () => { const response = await api<{ text: string }>(`explain/${run.run_id}`, {}); setExplained({ id: run.run_id, text: response.text }); await refresh(); }); }}><Play size={14} aria-hidden="true" />Request model explanation</button></div>}
      {explanation && <p className="verdict">{explanation}</p>}
    </VerdictCard>}
  </>;
}
