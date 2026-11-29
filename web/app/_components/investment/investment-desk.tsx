"use client";

import { useId, useState, type ReactNode } from "react";
import { ArrowDown, Check, ChevronRight, GitBranch, RefreshCw, Search, X } from "lucide-react";
import type { InvestmentCandidate, InvestmentCheck, InvestmentDesk as Desk } from "../../_lib/investment-desk";
import { human, signedScore, sourceTitle, wholePercent } from "../types";
import { formatIst } from "../ui";
import AnimatedList from "../react-bits/AnimatedList/AnimatedList";
import BorderGlow from "../react-bits/BorderGlow/BorderGlow";
import styles from "./investment-desk.module.css";

type DeskProps = {
  desk: Desk | null;
  loading: boolean;
  error?: string | null;
  selectedCompanyId: string | null;
  onSelect: (companyId: string) => void;
  onInspect: (companyId?: string) => void;
  onRefresh: () => void;
  emptyAction: ReactNode;
  inspector: ReactNode;
};

function status(candidate: InvestmentCandidate) {
  if (candidate.shortlisted) return "Shortlisted";
  return candidate.passed ? "Passed · outside shortlist" : "Filtered out";
}

const fieldLabels: Record<string, string> = {
  evidence_score: "Evidence score", coverage: "Evidence coverage", direction: "Direction", rsi14: "14-session RSI",
};
const operators: Record<string, string> = { ">=": "≥", "<=": "≤", "==": "=", "!=": "≠" };

function checkValue(field: string, value: string | number | null) {
  if (value == null) return "Unavailable";
  if (typeof value === "string") return human(value);
  if (field === "coverage") return wholePercent(value);
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 }).format(value);
}

function ruleText(check: InvestmentCheck) {
  const [field, operator] = check.rule.split(" ");
  if (check.limit == null) return { title: check.rule, observed: check.reason };
  const limits = Array.isArray(check.limit) ? check.limit : [check.limit];
  const label = fieldLabels[field] ?? human(field);
  return {
    title: `${label} ${operators[operator] ?? operator} ${limits.map(value => checkValue(field, value)).join(", ")}`,
    observed: check.reason ?? checkValue(field, check.value),
  };
}

function ScreenSummary({ desk }: { desk: Desk }) {
  const short = new Set(desk.candidates.filter(candidate => candidate.shortlisted).map(candidate => candidate.companyId)).size;
  const assessed = new Set(desk.candidates.map(candidate => candidate.companyId)).size;
  const counts = [
    { label: "Shortlisted", count: short, color: styles.qualified },
    { label: "Outside shortlist", count: assessed - short, color: styles.filtered },
    { label: "Unassessed", count: desk.unassessed.length, color: styles.unassessed },
  ];
  return <section className={styles.summary} aria-label="Screen coverage">
    <div className={styles.origin}>
      <strong>Point-in-time evidence</strong>
      <span>Evidence cutoff <time dateTime={desk.asOf}>{formatIst(desk.asOf)}</time></span>
    </div>
    <div className={styles.distribution}>
      <div className={styles.counts}>{counts.map(item => <span key={item.label}>
        <i className={item.color} aria-hidden="true" /><b>{item.count}</b> {item.label}
      </span>)}</div>
      <div className={styles.strip} aria-hidden="true">{counts.filter(item => item.count > 0).map(item =>
        <i key={item.label} className={item.color} style={{ flexGrow: item.count }} />)}</div>
    </div>
  </section>;
}

function CandidateRow({ candidate, selected }: { candidate: InvestmentCandidate; selected: boolean }) {
  const row = <span className={styles.candidate} data-selected={selected}>
      <span className={styles.rank}>{candidate.rank ?? "–"}</span>
      <span className={styles.company}><strong>{candidate.name}</strong><small>{candidate.symbol}</small></span>
      <b className={styles.rowScore}>{signedScore(candidate.news?.ranking_score ?? candidate.score)}</b><ChevronRight size={15} aria-hidden="true" />
    </span>;
  return candidate.shortlisted && candidate.rank === 1
    ? <BorderGlow className={styles.topRow} backgroundColor="transparent" borderRadius={8}
      glowColor="36 88 60" colors={["#f2a93b", "#ebbe75", "#c48732"]} glowRadius={10}
      glowIntensity={0.32} fillOpacity={0.03}>{row}</BorderGlow>
    : row;
}

function Reasons({ candidate }: { candidate: InvestmentCandidate }) {
  const run = candidate.run;
  const assessment = run?.assessment;
  const inputs = assessment?.inputs;
  const components = Object.entries(inputs?.components ?? {});
  const cautions = run?.plain_reasons?.length ? run.plain_reasons
    : [...(assessment?.conflicts ?? []), ...(assessment?.abstention_reasons ?? [])];
  const summary = run?.plain_summary || assessment?.explanation;
  return <>
    {summary && <p className={styles.reason}>{summary}</p>}
    {!run && <p className={styles.reason}>The screen returned these rule checks. The linked assessment is unavailable in this workspace view.</p>}
    {components.length > 0 && <div className={styles.drivers} aria-label="Evidence components">
      {components.map(([key, value]) => <div className={styles.driver} key={key}>
        <span>{key === "equity" ? "Stock vs benchmark" : key === "commodity" ? "Commodity exposure" : human(key)}</span>
        <span className={styles.driverBar} aria-hidden="true">{value != null && <i
          data-negative={value < 0} style={{ width: `${Math.min(1, Math.abs(value)) * 50}%` }} />}</span>
        <b>{signedScore(value)}</b>
      </div>)}
    </div>}
    {cautions.length > 0 && <div className={styles.cautions}><strong>Evidence limitations</strong>
      <ul>{cautions.map((reason, index) => <li key={index}>{reason}</li>)}</ul>
    </div>}
    {candidate.article && <div className={styles.article}>
      <span>Source event</span>
      <p>{candidate.article.story_title || sourceTitle(candidate.article.text, 250).title}</p>
    </div>}
    <div className={styles.checks}>
      <h4>Screening rules</h4>
      <ul>{candidate.checks.map((check, index) => {
        const { title, observed } = ruleText(check);
        const Icon = check.passed ? Check : X;
        return <li key={index}><Icon size={15} aria-label={check.passed ? "Pass" : "Fail"} role="img"
          className={check.passed ? styles.pass : styles.fail} /><strong>{title}</strong><span>{observed}</span></li>;
      })}</ul>
    </div>
  </>;
}

function CompareCandidates({ current, candidates }: { current: InvestmentCandidate; candidates: InvestmentCandidate[] }) {
  const [choice, setChoice] = useState("");
  const selectId = useId();
  const others = candidates.filter(row => row.companyId !== current.companyId);
  const other = others.find(row => row.companyId === choice) ?? others[0];
  if (!other) return null;
  const rowFor = (label: string, value: (row: InvestmentCandidate) => string) =>
    <tr key={label}><th scope="row">{label}</th><td>{value(current)}</td><td>{value(other)}</td></tr>;
  const ruleNames = [...new Set([...current.checks, ...other.checks].filter(check => check.limit != null).map(check => check.rule))];
  return <details className={styles.compare}>
    <summary>Compare two companies<ChevronRight size={17} aria-hidden="true" /></summary>
    <div className={styles.compareBody}>
      <div className={styles.compareSelector}><label htmlFor={selectId}>Compare {current.symbol} with</label>
        <select id={selectId} value={other.companyId} onChange={event => setChoice(event.target.value)}>
          {others.map(row => <option key={row.companyId} value={row.companyId}>{row.name} ({row.symbol})</option>)}
        </select>
      </div>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Company comparison"><table><caption className="sr-only">Side-by-side evidence at the same cutoff</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col">{current.symbol}</th><th scope="col">{other.symbol}</th></tr></thead>
        <tbody>
          {rowFor("Screen result", status)}
          {rowFor("Research rank", row => row.rank == null ? "Unranked" : `#${row.rank}`)}
          {rowFor("Evidence score", row => signedScore(row.score))}
          {(current.news || other.news) && rowFor("Policy news adjustment", row => signedScore(row.news?.adjustment))}
          {ruleNames.map(rule => {
            const reference = [...current.checks, ...other.checks].find(check => check.rule === rule)!;
            return rowFor(ruleText(reference).title, row => {
              const check = row.checks.find(item => item.rule === rule);
              return check ? `${check.passed ? "Pass" : "Fail"} · ${ruleText(check).observed}` : "Unavailable";
            });
          })}
        </tbody>
      </table></div>
    </div>
  </details>;
}

export function InvestmentDesk({ desk, loading, error, selectedCompanyId, onSelect, onInspect, onRefresh, emptyAction, inspector }: DeskProps) {
  const selected = desk?.candidates.find(row => row.companyId === selectedCompanyId) ?? desk?.candidates[0];
  const groups = [
    { title: "Shortlist", rows: desk?.candidates.filter(row => row.shortlisted) ?? [] },
    { title: "Outside the shortlist", rows: desk?.candidates.filter(row => !row.shortlisted) ?? [] },
  ];
  return <section className={styles.desk} aria-labelledby="investment-desk-title">
    <header className={styles.sectionHeading}><h2 id="investment-desk-title">Investment desk</h2>
      <p>Compare the evidence and rule checks behind each ranked company.</p></header>
    {error ? <section className={styles.message} role="alert"><h2>Ranking unavailable</h2><p>{error}</p>
      <button type="button" className="button secondary" onClick={onRefresh}><RefreshCw size={15} />Retry screen</button>
    </section> : loading ? <div role="status" className={styles.message}><h2>Screening companies…</h2><p>Checking saved assessments against the cutoff and screening rules.</p></div>
    : desk ? <>
      <ScreenSummary desk={desk} />
      {desk.marketNews && <aside className={styles.newsSummary} aria-label="Global policy news">
        <h2>Global policy news</h2>
        <p>Fed and ECB rate changes are eligible for four days. The adjustment is experimental and applies only to companies that pass the screen.</p>
        {desk.marketNews.events.length > 0 ? <ul>{desk.marketNews.events.map(event => <li key={event.url}>
          <a href={event.url} target="_blank" rel="noreferrer">{event.source} rate {event.action}</a>
          <span> · Available {formatIst(event.available_at)}</span>
        </li>)}</ul> : <p>No qualifying rate change was found at this cutoff.</p>}
      </aside>}
      {desk.candidates.length === 0 ? <section className={styles.message}>
        <Search size={23} aria-hidden="true" /><h2>No eligible assessments</h2>
        <p>Analyse real company news or choose a cutoff after a saved assessment to build the shortlist.</p>
        {emptyAction}
      </section> : selected && <div className={styles.board}>
        <section className={styles.roster} aria-label="Company rankings">
          <h2>Company rankings</h2><p className={styles.help}>Select a company to inspect its evidence.</p>
          {groups.map(({ title, rows }) => (rows.length > 0 || title === "Shortlist") && <div className={styles.group} key={title}>
            <div className={styles.groupHead}><h3>{title} <span>{rows.length}</span></h3>
              {rows.length > 0 && <small>{desk.marketNews && title === "Shortlist" ? "Ranking score" : "Score"} {title === "Shortlist" && <ArrowDown size={12} aria-hidden="true" />}</small>}</div>
            {rows.length > 0 ? <AnimatedList items={rows.map(candidate => ({ id: candidate.companyId, title: candidate.name }))}
              ariaLabel={title} animation="fade" animateOnce width="100%" maxHeight="none" gap={4} frame={false}
              selectedIndex={rows.findIndex(candidate => candidate === selected)}
              selectOnHover={false} showGradients={false} className={styles.rankingList}
              onItemSelect={(_, index) => onSelect(rows[index].companyId)}
              renderItem={(_, index) => <CandidateRow candidate={rows[index]} selected={rows[index] === selected} />}
             />
            : <p className={styles.noShortlist}>No company met every rule at this cutoff.</p>}
          </div>)}
        </section>
        <div className={styles.evidenceColumn}>
        <section className={styles.detail} aria-label={`Evidence for ${selected.name}`}>
          <header className={styles.detailHead}>
            <div><span className={styles.verdict}>{selected.shortlisted ? `Rank #${selected.rank} · Shortlisted` : status(selected)}</span>
              <h2>{selected.name}</h2><span className={styles.symbol}>{selected.symbol}</span></div>
            <div className={styles.score}><span>Evidence score</span><b>{signedScore(selected.score)}</b></div>
          </header>
          <div className={styles.detailBody}>
            {selected.news && <div className={styles.newsSummary}>
              <h3>News-adjusted rank</h3>
              <p>Base rank #{selected.news.base_rank} · Policy adjustment {signedScore(selected.news.adjustment)} · Ranking score {signedScore(selected.news.ranking_score)}</p>
              <p>{selected.news.exposure || "No directional rate exposure is assigned to this company."}</p>
            </div>}
            <Reasons candidate={selected} />
            <button className={styles.trace} type="button" onClick={() => onInspect(selected.companyId)}>
              <GitBranch size={16} aria-hidden="true" />Inspect this pipeline
            </button>
          </div>
          <CompareCandidates current={selected} candidates={desk.candidates} />
        </section>
        {inspector}
        </div>
      </div>}
      {desk.unassessed.length > 0 && <details className={styles.unseen}>
        <summary>Companies without an eligible assessment ({desk.unassessed.length})</summary>
        <ul>{desk.unassessed.map(row => <li key={row.instrument_id}>{row.name}</li>)}</ul>
      </details>}
      <p className={styles.footnote}>Scores measure historical evidence from −1 to +1. Future returns and the probability of a gain require separate validation.</p>
    </> : <div className={styles.message}><h3>Ready to screen</h3><p>Run the screen to rank eligible company assessments.</p></div>}
  </section>;
}
