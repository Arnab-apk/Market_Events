"use client";

import { ArrowDownToLine, CheckCircle2, FileJson, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, type PanelProps, Status } from "../research-app";
import { StatTile, VerdictPill, verdictOf } from "../simple-ui";
import { type Outcome, downloadJson, format, human, policyLabel, signedPercent, signedScore, wholePercent } from "../types";
import { Term, Time } from "../ui";
import { ErrorMessage, Loading, useAction } from "./panel-feedback";
import { POLICIES } from "./research-records";

const tierOf = (model: string) => /slm|small/i.test(model) ? "small" : /llm|large/i.test(model) ? "large" : "other";

type PolicyRow = { mode: string; policy: string; runs: number; calls: number; failed_calls: number; input_tokens: number | null; output_tokens: number | null; usage_complete?: boolean; mean_run_latency_ms: number; assessed_runs?: number; abstentions: number; estimated_cost?: number | null; cost_currency?: string | null };

type Matched = { mode: string; article_id: string; decision_time: string; policies: string[]; run_ids: string[]; all_three_policies?: boolean };

type ComparisonOutcome = Outcome & { mode?: string | null; policy?: string | null; article_id?: string | null };

type AgreementGroup = { mode: string; policy: string; runs: number; filter_recall?: number | null; filter_precision?: number | null; uncertain_rate?: number | null; extractions?: number; field_accuracy?: Record<string, number | null>; validation_status_rates?: Record<string, number | null>; abstention_rate?: number | null };

type Agreement = { label?: string; groups?: AgreementGroup[]; notes?: string[]; unlabelled_runs?: number; gold_version?: string | null } | null | undefined;

type Comparisons = { provenance: string; policy_summary: PolicyRow[]; matched_inputs?: Matched[]; outcomes?: ComparisonOutcome[]; extraction_agreement?: Agreement };

const rate = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value * 100)}%`;

export function ComparisonsPanel({ api, data, refresh, href }: PanelProps) {
  const [result, setResult] = useState<Comparisons | null>(null);
  const action = useAction();
  const { execute } = action;
  useEffect(() => {
    if (!data.runs.length) return;
    let active = true;
    void execute(async () => { const next = await api<Comparisons>("comparisons"); if (active) { setResult(next); } });
    return () => { active = false; };
    // Auto-load once per workspace; the comparison is read-only and never calls a model.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  const runsById = new Map(data.runs.map(run => [run.run_id, run]));
  const order = (policy: string) => { const index = POLICIES.indexOf(policy as typeof POLICIES[number]); return index < 0 ? 99 : index; };
  const tiers = (row: PolicyRow) => {
    const counts = { small: 0, large: 0, other: 0 };
    data.runs.filter(run => run.mode === row.mode && run.policy === row.policy)
      .forEach(run => run.calls.filter(call => call.task === "filter" || call.task === "extraction").forEach(call => { counts[tierOf(call.model)]++; }));
    return counts;
  };
  const policyRows = (result?.policy_summary ?? []).slice().sort((a, b) => order(a.policy) - order(b.policy) || a.mode.localeCompare(b.mode));
  const showCost = policyRows.some(row => row.estimated_cost != null);
  const agreement = result?.extraction_agreement?.groups?.length ? result.extraction_agreement : null;
  const agreementRows = (agreement?.groups ?? []).slice().sort((a, b) => order(a.policy) - order(b.policy));
  const matched = (result?.matched_inputs || []).filter(group => group.policies.length > 1);
  const outcomes = result?.outcomes || [];
  const reload = () => action.execute(async () => { await api("outcomes", {}); await refresh(); setResult(await api<Comparisons>("comparisons")); });
  const methodName = (policy: string, mode?: string) => <><strong><Term name={policyLabel(policy)} /></strong><small className="cell-note">{policy}{mode ? ` · ${mode}` : ""}</small></>;
  if (!data.runs.length) return <section className="card flow"><Empty title="Nothing to compare yet" description={<>Analyse at least one story. “Run all three methods and compare” (Analyse › More options) fills this page in one click.</>} action={<Link className="button primary" href={href("analyse")}>Analyse a story</Link>} /></section>;
  return <>
    <section className="card flow">
      <div className="card-head"><h2>Compare methods</h2><div className="actions">
        <button type="button" className="button secondary" disabled={action.busy} onClick={() => { void action.execute(async () => setResult(await api<Comparisons>("comparisons"))); }}>{action.busy ? <LoaderCircle size={15} className="spin" aria-hidden="true" /> : <FileJson size={15} aria-hidden="true" />}Reload comparisons</button>
        <button type="button" className="button primary" disabled={action.busy} onClick={() => { void reload(); }}><CheckCircle2 size={15} aria-hidden="true" />Evaluate later outcomes</button>
      </div></div>
      <p className="muted">The same stories, run three ways of splitting work between a small and a large model. Loading reads saved runs only and never calls a model. Replay timings show the pipeline, not real model savings.</p>
      {result && <p className="muted small">{result.provenance}</p>}
      <ErrorMessage message={action.error} />
    </section>
    {!result && action.busy && <Loading text="Reading saved runs…" />}
    {result && <>
      {policyRows.length > 0 && <div className="stat-grid">{POLICIES.map(policy => { const rows = policyRows.filter(row => row.policy === policy); return <StatTile key={policy} label={<Term name={policyLabel(policy)} />} value={`${format(rows.reduce((sum, row) => sum + row.calls, 0), 0)} model calls`} detail={`${rows.reduce((sum, row) => sum + row.runs, 0)} runs · ${rows.reduce((sum, row) => sum + row.abstentions, 0)} abstained`} />; })}<StatTile label={<Term name="Later outcome">Later outcomes</Term>} value={format(outcomes.length, 0)} detail="Checked after the decision" /></div>}
      <section className="card flow"><div className="card-head"><h2>Method usage</h2><button type="button" className="button secondary" onClick={() => downloadJson(result, "research-comparisons.json")}><ArrowDownToLine size={15} aria-hidden="true" />Download comparisons</button></div>
        <div className="table-scroll"><table><thead><tr><th scope="col">Method</th><th scope="col">Runs</th><th scope="col"><Term name="Model calls (small · large)">Model calls</Term></th><th scope="col">Failures</th><th scope="col"><Term name="Input / output tokens" /></th>{showCost && <th scope="col"><Term name="Estimated cost" /></th>}<th scope="col"><Term name="Mean latency" /></th><th scope="col"><Term name="Abstention rate">Abstentions</Term></th></tr></thead>
          <tbody>{policyRows.map(row => { const tier = tiers(row); return <tr key={`${row.mode}:${row.policy}`}>
            <td>{methodName(row.policy, row.mode)}</td>
            <td className="numeric">{row.runs}</td>
            <td className="numeric">{row.calls}<small className="cell-note">{tier.small} small · {tier.large} large</small></td>
            <td className="numeric">{row.failed_calls}</td>
            <td>{row.input_tokens == null && row.output_tokens == null ? <span className="muted">{row.mode === "replay" ? "Not recorded in replay" : "Usage incomplete"}</span> : `${format(row.input_tokens, 0)} / ${format(row.output_tokens, 0)}`}</td>
            {showCost && <td className="numeric">{row.estimated_cost == null ? <span className="muted">Unavailable</span> : `${row.cost_currency ? `${row.cost_currency} ` : ""}${format(row.estimated_cost, 4)}`}</td>}
            <td className="numeric">{format(row.mean_run_latency_ms)} ms</td>
            <td className="numeric">{row.abstentions}</td>
          </tr>; })}</tbody></table></div>
        <p className="muted small">Model calls splits filter and extraction calls by recorded model size.{showCost && " Estimated cost uses configured per-1k token prices and appears only for live groups with complete token counts."} Replay latency measures the app, not model speed.</p></section>
      {outcomes.length > 0 && <section className="card flow"><div className="card-head"><h2><Term name="Later outcome">Later outcomes</Term></h2><span className="muted small">Checked after the decision</span></div>
        <div className="table-scroll"><table className="fit-table"><thead><tr><th scope="col">Article</th><th scope="col">Method</th><th scope="col">Status</th><th scope="col"><Term name="Evidence label" /></th><th scope="col"><Term name="Outcome label" /></th><th scope="col"><Term name="Gross / Net return">Net return</Term></th><th scope="col"><Term name="Benchmark return (outcome)">Benchmark</Term></th><th scope="col"><Term name="Excess return (outcome)">Excess return</Term></th></tr></thead><tbody>{outcomes.slice().sort((a, b) => order(a.policy ?? "") - order(b.policy ?? "")).map(row => { const run = runsById.get(row.run_id); return <tr key={row.run_id}><td><strong>{row.article_id || "—"}</strong><small className="cell-note">run {row.run_id.slice(0, 8)}</small></td><td>{row.policy ? policyLabel(row.policy) : "—"}</td><td><Status value={row.status} /></td><td>{run ? <VerdictPill verdict={verdictOf(run)} /> : "—"}</td><td>{row.label ? human(row.label) : "—"}</td><td className="numeric">{signedPercent(row.net_return)}</td><td className="numeric">{signedPercent(row.benchmark_return)}</td><td className="numeric">{signedPercent(row.excess_return)}</td></tr>; })}</tbody></table></div>
        <p className="muted small">Next session open → 5th session close, after round-trip costs. The evidence label describes the decision; the outcome label measures what holding the stock did next. {data.workspace === "demo" ? "Synthetic test prices: these show how checking works, not real-market performance." : "Outcomes never change the saved verdict."}</p></section>}
      {matched.length > 0 && <details className="card fold"><summary>Same article, different methods ({matched.length} matched {matched.length === 1 ? "article" : "articles"})</summary>
        <div className="table-scroll"><table className="fit-table"><thead><tr><th scope="col">Article · cutoff</th>{POLICIES.map(policy => <th scope="col" key={policy}><Term name={policyLabel(policy)} /></th>)}</tr></thead>
          <tbody>{matched.map(group => <tr key={`${group.mode}:${group.article_id}:${group.decision_time}`}><td><strong>{group.article_id}</strong><small className="cell-note"><Time value={group.decision_time} /> · {group.mode}</small></td>{POLICIES.map(policy => { const run = group.run_ids.map(id => runsById.get(id)).find(item => item?.policy === policy); return <td key={policy}>{run ? <><VerdictPill verdict={verdictOf(run)} /><small className="cell-note">score {signedScore(run.assessment?.evidence_score)} · coverage {wholePercent(run.assessment?.coverage)}</small></> : <span className="muted">Not run</span>}</td>; })}</tr>)}</tbody></table></div></details>}
      {agreement && <details className="card fold"><summary>Agreement with hand labels · <Term name="Synthetic sanity check">synthetic sanity check</Term></summary>
        <p className="muted">{agreement.label || "Synthetic sanity check on authored articles, not a benchmark."}</p>
        <div className="table-scroll"><table className="fit-table"><thead><tr><th scope="col">Method</th><th scope="col">Runs</th><th scope="col"><Term name="Filter recall" /></th><th scope="col"><Term name="Filter precision" /></th><th scope="col"><Term name="Uncertain → escalated" /></th><th scope="col"><Term name="Event type / Company / Commodity (accuracy)">Event type</Term></th><th scope="col"><Term name="Event type / Company / Commodity (accuracy)">Company</Term></th><th scope="col"><Term name="Event type / Company / Commodity (accuracy)">Commodity</Term></th><th scope="col"><Term name="Validated spans" /></th><th scope="col"><Term name="Abstention rate" /></th></tr></thead>
          <tbody>{agreementRows.map(row => <tr key={`${row.mode}:${row.policy}`}><td>{methodName(row.policy, row.mode)}</td><td className="numeric">{row.runs}</td><td className="numeric">{rate(row.filter_recall)}</td><td className="numeric">{rate(row.filter_precision)}</td><td className="numeric">{rate(row.uncertain_rate)}</td><td className="numeric">{rate(row.field_accuracy?.event_type)}</td><td className="numeric">{rate(row.field_accuracy?.company_id)}</td><td className="numeric">{rate(row.field_accuracy?.commodity_id)}</td><td className="numeric">{rate(row.validation_status_rates?.validated)}</td><td className="numeric">{rate(row.abstention_rate)}</td></tr>)}</tbody></table></div>
        <p className="muted small">Event type, company and commodity columns are field accuracy on saved extractions. {agreement.unlabelled_runs ? `${agreement.unlabelled_runs} saved runs have no hand label and are counted, not scored.` : ""}</p>{agreement.notes?.length ? <ul className="summary-list">{agreement.notes.map(note => <li key={note}>{note}</li>)}</ul> : null}</details>}
      <details className="card fold"><summary>Matched cohorts, run manifest and ablations (JSON)</summary><pre className="json">{JSON.stringify(result, null, 2)}</pre></details>
    </>}
  </>;
}
