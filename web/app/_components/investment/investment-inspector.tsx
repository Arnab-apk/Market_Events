"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Check, ChevronRight, CircleMinus, FileText, ListFilter, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { AgentStage, InvestmentCandidate, InvestmentDesk } from "../../_lib/investment-desk";
import type { Href } from "../research-app";
import { format, human, isSyntheticSource, policyLabel, sourceBody, sourceTitle, type Api, type Run } from "../types";
import { Time } from "../ui";
import { ModelStatistics } from "./model-statistics";
import { FadeContent } from "../motion/fade-content";
import styles from "./investment-inspector.module.css";

const stages = [
  { id: "source", title: "Source article", icon: FileText },
  { id: "execution", title: "Analysis trace", icon: Activity },
  { id: "market", title: "Market inputs", icon: SlidersHorizontal },
  { id: "screen", title: "Screening rules", icon: ListFilter },
] as const;
type Stage = (typeof stages)[number]["id"];
type Props = { desk: InvestmentDesk | null; selectedCompanyId: string | null; api: Api; href: Href; loading: boolean };

export function InvestmentInspector({ desk, selectedCompanyId, api, href, loading }: Props) {
  const candidate = desk?.candidates.find(row => row.companyId === selectedCompanyId) ?? desk?.candidates[0];
  return <section id="pipeline-inspector" tabIndex={-1} className={styles.inspector} aria-labelledby="pipeline-title">
    <header className={styles.intro}>
      <div>
        <h2 id="pipeline-title">Pipeline inspector</h2>
        <p>{candidate ? <>Follow the saved evidence and screening checks for <strong>{candidate.name}</strong>.</> : "Inspect the records behind a company’s screening result."}</p>
      </div>
      {candidate?.runId && <Link className={styles.link} href={href("results", { tab: "saved", run: candidate.runId })}>Open saved run <ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </header>
    {desk?.workflow && <FadeContent key={desk.asOf}><AgentRun stages={desk.workflow.stages} /></FadeContent>}
    {loading ? <p className={styles.empty} role="status">Waiting for the screening result…</p> :
      candidate && desk ? <CandidateTrace key={JSON.stringify([desk.provenance, desk.asOf, candidate.companyId, candidate.runId])} desk={desk} candidate={candidate} api={api} /> :
      <p className={styles.empty}>{desk ? "The screen returned no company records for this cutoff. Try another cutoff or analyse an article." : "Run a screen to inspect its evidence."}</p>}
  </section>;
}

function AgentRun({ stages }: { stages: AgentStage[] }) {
  return <section className={styles.agentRun} aria-labelledby="agent-run-title">
    <h3 id="agent-run-title">Multi-agent ranking</h3>
    <ol>{stages.map(stage => <li key={stage.key}>
      <div className={styles.agentHeading}><strong>{stage.name}</strong><span data-status={stage.status}>{human(stage.status)}</span></div>
      <p>{stage.summary}</p>
      <div className={styles.agentDetails}>
        {Object.entries(stage.counts).map(([label, count]) => <span key={label}>{count} {label}</span>)}
        <span>{format(stage.elapsed_ms, 2)} ms</span>
      </div>
    </li>)}</ol>
  </section>;
}

function CandidateTrace({ desk, candidate, api }: { desk: InvestmentDesk; candidate: InvestmentCandidate; api: Api }) {
  const [stage, setStage] = useState<Stage>("execution");
  const { run, article, checks } = candidate;
  const syntheticArticle = article && (desk.synthetic || sourceTitle(article.text).synthetic || isSyntheticSource(article.source_url));
  const passed = checks.filter(check => check.passed).length;
  const counts: Record<Stage, string> = {
    source: article ? "Article recorded" : "Article unavailable",
    execution: run ? human(run.mode) + " · " + human(run.status) : "Run unavailable",
    market: run?.features ? `${run.features.observation_ids.length} feature references` : "Snapshot unavailable",
    screen: `${passed} of ${checks.length} passed`,
  };

  return <div className={styles.trace}>
    <div role="group" aria-label="Inspect evidence stage" className={styles.stages}>
      {stages.map(({ id, title, icon: Icon }) => <button key={id} type="button" aria-pressed={id === stage} aria-controls="pipeline-detail" className={styles.stage} onClick={() => setStage(id)}>
        <span className={styles.node}><Icon size={16} aria-hidden="true" /></span>
        <span className={styles.caption}><strong>{title}</strong><small>{counts[id]}</small></span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>)}
    </div>
    <div id="pipeline-detail" className={styles.detail} role="region" aria-label={stages.find(item => item.id === stage)?.title}>
      {stage === "source" && <>
        <h3>Source article</h3>
        {article ? <>
          <p className={styles.meta}>{syntheticArticle ? "Synthetic article" : desk.provenance} · First seen <Time value={article.first_seen_at} /></p>
          <blockquote className={styles.source}>{sourceBody(article.text)}</blockquote>
          {!syntheticArticle && /^https?:\/\//i.test(article.source_url) && <a className={styles.link}
            href={article.source_url} target="_blank" rel="noreferrer">Open source article <ArrowUpRight size={14} aria-hidden="true" /></a>}
          {!!run?.extraction?.source_spans.length && <details><summary>Quoted passages ({run.extraction.source_spans.length})</summary>
            <ul>{run.extraction.source_spans.map((span, i) => <li key={i}>{span}</li>)}</ul>
          </details>}
        </> : <p>The workspace has no article text for this screening record.</p>}
      </>}
      {stage === "execution" && <ExecutionTrace run={run} />}
      {stage === "market" && <>
        <h3>Market inputs</h3>
        {run ? <>
          <p className={styles.meta}>Saved decision cutoff · <Time value={run.decision_time} /></p>
          {run.features ? <>
            <dl className={styles.facts}>
              <div><dt>Missing features</dt><dd>{run.features.missing.map(human).join(", ") || "None recorded"}</dd></div>
              <div><dt>Stale features</dt><dd>{run.features.stale.map(human).join(", ") || "None recorded"}</dd></div>
            </dl>
            <details><summary>Feature values</summary><dl className={styles.facts}>{Object.entries(run.features.values).map(([key, value]) =>
              <div key={key}><dt>{human(key)}</dt><dd>{format(value, 5)}</dd></div>)}</dl></details>
          </> : <p>The run has no saved feature snapshot.</p>}
        </> : <p>The saved run is unavailable for this screening record.</p>}
        {candidate.runId && <ObservationRecords api={api} runId={candidate.runId} />}
      </>}
      {stage === "screen" && <>
        <h3>Screening rules</h3>
        <p className={styles.meta}>{desk.rulesVersion} · Screen cutoff <Time value={desk.asOf} /></p>
        {checks.length ? <ul className={styles.checks}>{checks.map((check, i) => <li key={i}>
          <span className={check.passed ? styles.pass : styles.fail}>{check.passed ? <Check size={15} /> : <CircleMinus size={15} />} {check.passed ? "Pass" : "Fail"}</span>
          <span><strong>{human(check.rule)}</strong><small>{check.value == null ? "Value unavailable" : `Observed ${typeof check.value === "number" ? format(check.value, 5) : check.value}`}{check.reason && ` · ${human(check.reason)}`}</small></span>
        </li>)}</ul> : <p>No rule checks were returned.</p>}
      </>}
    </div>
  </div>;
}

function ExecutionTrace({ run }: { run: Run | null }) {
  const timings = run?.stage_durations_ms;
  const measured = Object.entries(timings ?? {}).filter(([, duration]) => Number.isFinite(duration) && duration >= 0);
  const longest = Math.max(...measured.map(([, duration]) => duration), 1);
  return <>
    <h3>Analysis trace</h3>
    {run ? <>
      <p className={styles.meta}>{policyLabel(run.policy)} · {human(run.mode)}</p>
      <dl className={styles.facts}>
        <div><dt>Decision cutoff</dt><dd><Time value={run.decision_time} /></dd></div>
        <div><dt>Analysis runtime</dt><dd>{format(run.latency_ms, 1)} ms</dd></div>
      </dl>
      {measured.length > 0 && <div className={styles.timings} aria-label="Recorded stage timings">{measured.map(([name, duration]) => <div key={name}>
        <span>{human(name)}</span><span className={styles.track} aria-hidden="true"><i style={{ width: `${100 * duration / longest}%` }} /></span><span>{format(duration, 1)} ms</span>
      </div>)}</div>}
      <ModelStatistics calls={run.calls} />
      {run.calls.length > 0 && <details className={styles.calls}><summary>Model call records ({run.calls.length})</summary><ol>
        {run.calls.map((call, index) => <li key={index}><strong>{human(call.task)}</strong> · {human(call.status)}<small>{call.provider} / {call.model} · {human(call.mode)} · {format(call.latency_ms, 1)} ms</small>
          <small>Tokens in {format(call.input_tokens)} · out {format(call.output_tokens)}</small>{call.error && <small>{call.error}</small>}
        </li>)}
      </ol></details>}
      {run.error && <p className={styles.fail}>{run.error}</p>}
    </> : <p>The workspace has no saved run details for this screening record.</p>}
  </>;
}

type ObservationCase = {
  run: { run_id: string };
  observations: { observation_id: string; instrument_id: string; market_family: string; available_at: string; close: number; currency: string; unit: string }[];
  missing_observation_ids: string[];
};

function ObservationRecords({ api, runId }: { api: Api; runId: string }) {
  const [records, setRecords] = useState<ObservationCase | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setPending(true);
    setError("");
    try {
      const result = await api<ObservationCase>(`case/${encodeURIComponent(runId)}`);
      if (result.run.run_id !== runId) throw new Error("The returned observations belong to a different run.");
      setRecords({ run: result.run, observations: result.observations, missing_observation_ids: result.missing_observation_ids });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load observations.");
    } finally { setPending(false); }
  }
  return <div className={styles.observations}>
    {records ? <>
      <p role="status">{records.observations.length} observations resolved · {records.missing_observation_ids.length} missing</p>
      {records.observations.length > 0 && <details><summary>Referenced price observations</summary><ul className={styles.priceList}>
        {records.observations.map(row => <li key={row.observation_id}><strong>{row.instrument_id}</strong><span>{format(row.close)} {row.currency} / {row.unit}</span><small>Available <Time value={row.available_at} /></small></li>)}
      </ul></details>}
      {records.missing_observation_ids.length > 0 && <details><summary>Missing observation IDs</summary><ul>{records.missing_observation_ids.map(id => <li key={id}>{id}</li>)}</ul></details>}
    </> : <button className={styles.action} type="button" onClick={() => void load()} disabled={pending}>{pending ? "Loading observations…" : error ? "Retry observation lookup" : "Load referenced observations"}</button>}
    {error && <p role="alert" className={styles.fail}>{error}</p>}
  </div>;
}
