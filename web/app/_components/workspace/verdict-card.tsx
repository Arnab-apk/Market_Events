"use client";

import { ArrowDownToLine } from "lucide-react";
import Link from "next/link";
import { type ReactNode } from "react";
import { JsonView, type PanelProps, Status } from "../research-app";
import { ScoreBreakdown, ScoreValue, StatTile, VerdictPill, verdictOf } from "../simple-ui";
import { type Article, type Run, type Workspace, downloadJson, format, human, policyLabel, signedPercent, signedScore, wholePercent } from "../types";
import { Term, Time } from "../ui";
import { POLICIES, companyName, companyOf, indexName } from "./research-records";

const FEATURE_LABELS: Record<string, string> = {
  equity_return: "Equity return (reaction day)", benchmark_return: "Sector benchmark return", excess_return: "Equity excess return",
  relative_volume: "Relative volume (context only)", commodity_return: "Commodity return",
};

const COMMODITY_NAMES: Record<string, string> = { "MCX:CRUDEOIL": "Crude oil" };

const STATUS_COPY: Record<string, { title: string; text: string }> = {
  ineligible: { title: "This article wasn't available yet.", text: "It was first seen after your decision time. Move the decision time later to analyse it." },
  irrelevant: { title: "Not relevant: not a market event.", text: "The screening step found nothing that should move this company's stock. No price evidence was needed." },
  duplicate: { title: "Same text as an earlier article.", text: "It reuses that article's result rather than analysing it twice." },
  abstained: { title: "No verdict: a required condition was not met.", text: "The reasons are listed below. A direction is given only for earnings, orders or commodity supply disruptions with enough fresh price data." },
  failed: { title: "The analysis stopped early.", text: "Nothing was overwritten; you can retry as a linked repeat." },
  partial: { title: "The analysis stopped early.", text: "The call budget ran out. Nothing was overwritten; you can retry as a linked repeat." },
};

/** One row per score component: equity vs benchmark and, for commodity events, the exposure-adjusted commodity move. */
function breakdownRows(run: Run, data: Workspace) {
  const inputs = run.assessment?.inputs;
  const values = run.features?.values ?? {};
  const company = companyOf(data, null, run);
  const rule = inputs?.exposure?.rule;
  return Object.entries(inputs?.components ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number").map(([key, contribution]) => ({
    contribution,
    weight: inputs?.weights?.[key],
    label: key === "equity" ? <>Stock vs {indexName(company?.benchmark_id)} · {signedPercent(values.excess_return)}</>
      : key === "commodity" ? <>{COMMODITY_NAMES[rule?.commodity_id ?? run.extraction?.commodity_id ?? ""] ?? "Commodity"} {signedPercent(values.commodity_return)}{rule?.direction ? `, ${rule.direction < 0 ? "a cost" : "a benefit"} for ${company?.name ?? "this company"}` : ""}</>
      : human(key),
  }));
}

function ModelCalls({ run }: { run: Run }) {
  return <div className="table-scroll"><table><thead><tr><th scope="col"><Term name="Filter / Extraction">Task</Term></th><th scope="col">Model</th><th scope="col">Mode</th><th scope="col">Status</th><th scope="col"><Term name="Input / output tokens" /></th><th scope="col">Latency</th></tr></thead><tbody>{run.calls.map((call, index) => <tr key={index}><td>{human(call.task)}</td><td>{call.model}</td><td>{call.mode}</td><td><Status value={call.status} /></td><td>{call.input_tokens == null && call.output_tokens == null ? <span className="muted">Not reported</span> : `${format(call.input_tokens, 0)} / ${format(call.output_tokens, 0)}`}</td><td className="numeric">{format(call.latency_ms, 0)} ms</td></tr>)}</tbody></table></div>;
}

export function VerdictCard({ run, data, article, trio = [], fresh = false, href, onCutoff, auditOpen = false, inResults = false, snapshot, children }: {
  run: Run; data: Workspace; article?: Article; trio?: Run[]; fresh?: boolean; href: PanelProps["href"]; onCutoff?: (iso: string) => void;
  auditOpen?: boolean; inResults?: boolean; snapshot?: { value: unknown; name: string; label: string }; children?: ReactNode;
}) {
  const assessment = run.assessment;
  const direction = assessment?.direction;
  const outcome = data.outcomes.find(row => row.run_id === run.run_id);
  const features = Object.entries(run.features?.values || {});
  const reasons = run.plain_reasons?.length ? run.plain_reasons : [...(assessment?.conflicts ?? []), ...(assessment?.abstention_reasons ?? [])];
  const stateCopy = !assessment || direction === "abstain" ? STATUS_COPY[direction === "abstain" ? "abstained" : run.status] : undefined;
  const rows = breakdownRows(run, data);
  const extraction = run.extraction;
  const verdict = verdictOf(run);
  const notes = reasons.map((text, index) => assessment?.conflicts.length && index === 0 ? <><Term name="Conflict" />: {text}</> : text);
  return <section className="card flow verdict-card" aria-labelledby={`verdict-${run.run_id}`}>
    <div className="card-head"><h2 id={`verdict-${run.run_id}`}>Verdict</h2><span className="muted small">{fresh ? "New run" : "Saved run"} · <Time value={run.decision_time} /> · {policyLabel(run.policy)} · live models</span></div>
    {stateCopy && <div className="state-card"><strong>{stateCopy.title}</strong><p>{run.status === "ineligible" && article ? <>It was first seen at <Time value={article.first_seen_at} />, after your decision time (<Time value={run.decision_time} />).</> : assessment ? stateCopy.text : reasons[0] ?? run.plain_summary ?? stateCopy.text}</p>
      {run.status === "ineligible" && article && onCutoff && <div className="actions"><button type="button" className="button secondary" onClick={() => onCutoff(article.first_seen_at)}>Set decision time to first-seen time</button></div>}
      {run.status !== "completed" && <p className="muted small"><Term name="Run status">Status</Term>: <Status value={run.status} /></p>}</div>}
    {assessment && <>
      <div className="stat-grid">
        <StatTile label={<Term name="Evidence label">Evidence</Term>} value={<VerdictPill verdict={verdict} size="lg" />} />
        <StatTile label={<><Term name="Signed evidence score" /> (−1 to +1)</>} value={<ScoreValue value={assessment.evidence_score} verdict={verdict} />} detail={assessment.inputs.rules?.threshold == null ? undefined : `Threshold ±${format(assessment.inputs.rules.threshold)}`} />
        <StatTile label={<Term name="Evidence coverage">Data coverage</Term>} value={wholePercent(assessment.coverage)} detail={assessment.inputs.rules?.minimum_coverage == null ? undefined : `Minimum ${wholePercent(assessment.inputs.rules.minimum_coverage)}`} />
      </div>
      {run.plain_summary && <p className="verdict">{run.plain_summary}</p>}
      {rows.length > 0 ? <ScoreBreakdown rows={rows} formula={run.score_formula && <code className="score-formula">{run.score_formula}</code>} notes={notes} />
        : <>{run.score_formula && <p><code className="score-formula">{run.score_formula}</code></p>}{notes.length > 0 && <ul className="breakdown-notes">{notes.map((item, index) => <li key={index}>{item}</li>)}</ul>}</>}
    </>}
    {run.error && <div className="alert error">{run.error}</div>}
    {outcome?.status === "completed" && <p className="next-line"><span><Term name="Later outcome">What happened next</Term> <span className="muted">(next open → 5th close, after costs)</span></span><strong className={(outcome.net_return ?? 0) >= 0 ? "tone-success" : "tone-danger"}>{(outcome.net_return ?? 0) >= 0 ? "▲" : "▼"} {signedPercent(outcome.net_return)}</strong></p>}
    {outcome?.status === "pending" && <p className="next-line"><span><Term name="Later outcome">What happened next</Term></span><span className="muted">Waiting for five later trading days</span></p>}

    {features.length > 0 && <details className="fold"><summary>Numbers at the decision time</summary><div className="table-scroll"><table><thead><tr><th scope="col">Input</th><th scope="col">Value</th><th scope="col"><Term name="Available / Missing / Stale / Not applicable">Status</Term></th></tr></thead><tbody>{features.map(([key, value]) => <tr key={key}><td><Term name={FEATURE_LABELS[key] || human(key)} /></td><td className="numeric">{value == null ? "—" : key === "relative_volume" ? `${format(value, 2)}×` : signedPercent(value)}</td><td>{run.features?.missing.includes(key) ? "Missing" : run.features?.stale.includes(key) ? "Stale" : value == null ? "Not applicable" : "Available"}</td></tr>)}</tbody></table></div></details>}
    <details className="fold" open={auditOpen}><summary>Full audit trail (sources, model calls, rules)</summary>
      {extraction?.source_spans.length ? <><h3><Term name="Supporting source passages" /></h3><ul className="passages">{extraction.source_spans.map((text, index) => <li key={index}>{text}</li>)}</ul></> : null}
      {extraction && <dl className="facts"><div><dt>Event type</dt><dd>{human(extraction.event_type)}</dd></div><div><dt>Company</dt><dd>{companyName(data, extraction.company_id)}</dd></div><div><dt><Term name="Validated / Unsupported / Unresolved">Quote check</Term></dt><dd>{human(extraction.validation_status)}</dd></div>{assessment?.inputs?.exposure?.rule?.relationship && <div><dt><Term name="Exposure rule" /></dt><dd>{assessment.inputs.exposure.rule.relationship}</dd></div>}</dl>}
      <h3>Model call audit</h3><ModelCalls run={run} />
      <JsonView value={run} title="Inspect saved extraction, numbers and call trace (JSON)" />
    </details>
    {trio.length > 0 && <details className="fold" open><summary>Compare 3 methods</summary><PolicyTrio runs={trio} /></details>}
    {children}
    <div className="actions">
      <button type="button" className="button secondary" onClick={() => snapshot ? downloadJson(snapshot.value, snapshot.name) : downloadJson(run, `run-${run.run_id}.json`)}><ArrowDownToLine size={15} aria-hidden="true" />{snapshot?.label ?? "Download snapshot"}</button>
      {!inResults && <Link className="button secondary" href={href("results", { tab: "saved", run: run.run_id })}>Open in Evidence</Link>}
    </div>
    <p className="muted small">The score measures evidence strength. It is not a probability or a forecast.</p>
  </section>;
}

function PolicyTrio({ runs }: { runs: Run[] }) {
  const ordered = [...runs].sort((a, b) => POLICIES.indexOf(a.policy as typeof POLICIES[number]) - POLICIES.indexOf(b.policy as typeof POLICIES[number]));
  return <><div className="trio-grid">{ordered.map(run => <article key={run.run_id} className="trio-card">
    <h3><Term name={policyLabel(run.policy)} /></h3>
    <p className="muted small"><Term name="Filter / Extraction">Filter</Term> {run.calls.find(call => call.task === "filter")?.model || "—"} → extraction {run.calls.find(call => call.task === "extraction")?.model || "—"}</p>
    <dl><div><dt>Evidence</dt><dd><VerdictPill verdict={verdictOf(run)} /></dd></div><div><dt>Score</dt><dd>{signedScore(run.assessment?.evidence_score)}</dd></div><div><dt>Coverage</dt><dd>{wholePercent(run.assessment?.coverage)}</dd></div><div><dt>Status</dt><dd><Status value={run.status} /></dd></div></dl>
  </article>)}</div>
    <p className="muted small">The methods share the same evidence rules. Agreement describes these saved runs.</p></>;
}
