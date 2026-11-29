"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Empty, type PanelProps } from "../research-app";
import { Avatar, StoryRow, verdictOf } from "../simple-ui";
import { type Article, type Run, human, policyLabel, sourceBody } from "../types";
import { CutoffField, Term, Time, formatIst } from "../ui";
import { RefreshSchedule } from "../data-status";
import { ErrorMessage, Submit, useAction } from "./panel-feedback";
import { POLICIES, byNewest, companyOf, indexName, storyHeadline } from "./research-records";
import { VerdictCard } from "./verdict-card";

/** Newest saved run per article, for the verdict word in story lists. */
function latestByArticle(runs: Run[]) {
  const map = new Map<string, Run>();
  for (const run of [...runs].sort(byNewest)) if (!map.has(run.article_id)) map.set(run.article_id, run);
  return map;
}

/** Group exact-duplicate article texts so the story list doesn't repeat the same headline. */
function groupArticles(articles: Article[]) {
  const groups = new Map<string, Article[]>();
  for (const row of articles) {
    const key = row.text.trim();
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()];
}

export function EventsPanel(props: PanelProps) {
  const parameters = useSearchParams();
  const initialArticle = parameters.get("article");
  const initialCutoff = parameters.get("cutoff");
  const companyFilter = parameters.get("company");
  return <ArticleAnalysis key={JSON.stringify([initialArticle, initialCutoff, companyFilter])} {...props}
    initialArticle={initialArticle} initialCutoff={initialCutoff} companyFilter={companyFilter} />;
}

function ArticleAnalysis({ api, data, refresh, href, readOnly, initialArticle, initialCutoff, companyFilter }: PanelProps & {
  initialArticle: string | null; initialCutoff: string | null; companyFilter: string | null;
}) {
  const latest = useMemo(() => latestByArticle(data.runs), [data.runs]);
  const filteredCompany = data.companies.find(company => company.instrument_id === companyFilter);
  const filterName = filteredCompany?.name ?? companyFilter?.split(":").slice(-2).join(":");
  const scopedArticles = useMemo(() => companyFilter ? data.articles.filter(row =>
    companyOf(data, row, latest.get(row.article_id))?.instrument_id === companyFilter) : data.articles,
  [companyFilter, data, latest]);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [articleId, setArticleId] = useState(() => {
    const explicit = data.articles.find(row => row.article_id === initialArticle);
    if (explicit) return explicit.article_id;
    const ordered = [...scopedArticles].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const withEvidence = ordered.find(row => latest.get(row.article_id)?.assessment);
    return withEvidence?.article_id ?? ordered[0]?.article_id ?? "";
  });
  const [cutoff, setCutoff] = useState(() => initialCutoff || new Date().toISOString());
  const [policy, setPolicy] = useState("slm_delegate");
  const [pickerOpen, setPickerOpen] = useState(false);
  const storyHeading = useRef<HTMLHeadingElement>(null);
  const [repeat, setRepeat] = useState(false);
  const [result, setResult] = useState<Run | null>(null);
  const [trio, setTrio] = useState<Run[]>([]);
  const action = useAction();
  const article = data.articles.find(row => row.article_id === articleId);
  const shown = result ?? latest.get(articleId) ?? null;
  const company = companyOf(data, article, shown);
  function select(id: string) {
    setArticleId(id); setResult(null); setTrio([]);
    if (pickerOpen) {
      setPickerOpen(false);
      requestAnimationFrame(() => storyHeading.current?.focus());
    }
  }
  function analyse(policies: readonly string[]) {
    if (readOnly || !cutoff || !articleId || action.busy) return;
    setResult(null); setTrio([]);
    void action.execute(async () => {
      const runs: Run[] = [];
      for (const each of policies) runs.push(await api<Run>("analyse", { article_id: articleId, decision_time: cutoff, policy: each, mode: "live", repeat_run: policies.length === 1 && repeat }));
      if (runs.length > 1) setTrio(runs);
      setResult(runs.find(run => run.policy === policy) || runs.at(-1) || null);
      await refresh();
    });
  }
  const matchesFilter = (row: Article) => {
    const text = `${row.text} ${row.article_id} ${row.story_title ?? ""}`.toLowerCase();
    return !query || text.includes(query.toLowerCase());
  };
  const groups = groupArticles(scopedArticles.filter(matchesFilter));
  const row = (item: Article) => {
    const run = latest.get(item.article_id);
    const who = companyOf(data, item, run)?.name;
    return <StoryRow key={item.article_id} title={storyHeadline(item)} active={item.article_id === articleId} disabled={action.busy} onClick={() => select(item.article_id)}
      meta={who ?? formatIst(item.published_at)} verdict={run ? verdictOf(run) : undefined} />;
  };
  if (companyFilter && !article) return <section className="card flow"><Empty title={`No stories for ${filterName}`} description={filteredCompany ? "This workspace has no matching news for the company yet." : "This holding is outside the current research universe."} action={<div className="actions">
    {!readOnly && filteredCompany && <Link className="button primary" href={href("settings", { tab: "connections", company: filteredCompany.instrument_id })}>Refresh company news</Link>}
    <Link className="button secondary" href={href("analyse")}>Show all stories</Link>
  </div>} /></section>;
  if (!data.articles.length) return <section className="card flow"><Empty title="No stories yet" description={readOnly ? <RefreshSchedule /> : "Add a dated news article to begin your analysis."} action={!readOnly && <div className="actions">
    <Link className="button primary" href={href("settings", { tab: "connections" })}>Connect live data</Link>
    <Link className="button secondary" href={href("settings", { tab: "import" })}>Import news</Link>
  </div>} /></section>;
  return <div className="analyse-layout">
    <button type="button" className="button secondary story-picker-toggle" aria-expanded={pickerOpen} aria-controls="analyse-story-picker"
      onClick={() => setPickerOpen(open => !open)}>{pickerOpen ? "Close story picker" : "Change story"}</button>
    <aside id="analyse-story-picker" className={`card analyse-stories${pickerOpen ? " is-open" : ""}`} aria-labelledby="stories-title">
      <h2 id="stories-title">Stories <span className="muted">({data.articles.length})</span></h2>
      <label className="field">Search<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Company or phrase" /></label>
      {filterName && <p className="filter-chip">Showing stories about <strong>{filterName}</strong> <Link href={href("analyse")}>Show all</Link></p>}
      <div className="story-rows">
        {groups.map(group => { const [first, ...rest] = group; const open = expanded === first.article_id; return <div key={first.article_id} className="story-rows">
          {row(first)}
          {rest.length > 0 && <button type="button" className="text-button" aria-expanded={open} onClick={() => setExpanded(open ? null : first.article_id)}>{open ? "Hide" : "Show"} {rest.length} more {rest.length === 1 ? "version" : "versions"} with the same text</button>}
          {open && rest.map(row)}
        </div>; })}
        {!groups.length && <p className="muted">No stories match this search.</p>}
      </div>
    </aside>

    <div className="analyse-main">
      <section className="company-head" aria-label="Company">
        <Avatar name={company?.name ?? "?"} muted={!company} />
        <div><h1>{company?.name ?? "Unmatched story"}</h1>
          <p className="muted">{company ? [company.instrument_id.split(":")[0], company.trading_symbol ?? company.instrument_id.split(":").pop(), company.sector && human(company.sector), `benchmark ${indexName(company.benchmark_id)}`].filter(Boolean).join(" · ") : "No company in this workspace is named in the article."}</p></div>
      </section>

      <section className="card flow story-card" aria-labelledby="story-title">
        {article && <>
          <h2 id="story-title" ref={storyHeading} tabIndex={-1}>{storyHeadline(article)}</h2>
          <blockquote className="source-text">{sourceBody(article.text)}</blockquote>
          <p className="source-meta"><span><Term name="Published / First seen">Published</Term> <Time value={article.published_at} /></span><span>first seen <Time value={article.first_seen_at} /></span>{/^https?:\/\//i.test(article.source_url) && <a href={article.source_url} target="_blank" rel="noreferrer">Open source</a>}</p>
        </>}
        {!readOnly && <><form className="analyse-form" inert={action.busy} aria-busy={action.busy} onSubmit={event => { event.preventDefault(); analyse([policy]); }}>
          <CutoffField label={<Term name="Decision cutoff">Decision time</Term>} value={cutoff} onChange={value => { setCutoff(value); setResult(null); setTrio([]); }}
            hint="Only news and prices available before the decision time are used." />
          <div className="analyse-controls">
            <label className="field grow">Method<select value={policy} onChange={event => { setPolicy(event.target.value); setResult(null); }}>{POLICIES.map(each => <option key={each} value={each}>{policyLabel(each)}</option>)}</select><small><Term name={policyLabel(policy)}>What does this method do?</Term></small></label>
            <Submit busy={action.busy} disabled={!cutoff || !articleId}>Analyse with configured models</Submit>
          </div>
          <p className="muted small">This sends the article to your configured model providers.</p>
          <details className="more-options"><summary>More options</summary>
            <div className="more-body">
              <label className="check-label"><input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} /><span><Term name="Explicit repeat experiment">Repeat experiment</Term> (creates a linked run)</span></label>
              <div className="actions"><button type="button" className="button secondary" disabled={action.busy || repeat || !articleId || !cutoff} onClick={() => analyse(POLICIES)}>Run all three methods and compare</button></div>
            </div>
          </details>
        </form>
        <ErrorMessage message={action.error} /></>}
      </section>

      <p className="sr-only" role="status">{action.busy ? "Analysing…" : result ? `Analysis saved: ${result.assessment ? human(result.assessment.direction) : human(result.status)}` : ""}</p>
      {shown ? <VerdictCard run={shown} data={data} article={article} trio={trio} fresh={Boolean(result)} href={href} onCutoff={readOnly ? undefined : value => { setCutoff(value); setResult(null); }} />
        : <section className="card flow"><p className="muted">No saved run for this story yet. {readOnly ? <RefreshSchedule /> : "Choose a decision time and a method, then press Analyse."}</p></section>}
    </div>
  </div>;
}
