"use client";

import { ArrowDownToLine, Play, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { JsonView, type PanelProps, Status } from "../research-app";
import { StatTile } from "../simple-ui";
import { downloadJson, format, human } from "../types";
import { Term, Time } from "../ui";
import { ErrorMessage, Submit, useAction } from "./panel-feedback";
import { storyHeadline } from "./research-records";

type ImportResult = { added: number; errors: Record<string, unknown>[]; warnings: string[] };

function rowError(error: Record<string, unknown>, index: number) {
  const line = error.line ?? error.row ?? error.line_number ?? index + 1;
  const message = String(error.error ?? error.message ?? error.detail ?? JSON.stringify(error));
  return `Line ${line}: ${message}`;
}

export function ImportsPanel({ api, data, refresh, href }: PanelProps) {
  const [kind, setKind] = useState("articles");
  const [content, setContent] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [allErrors, setAllErrors] = useState(false);
  const action = useAction();
  const [article, setArticle] = useState({ article_id: "", source_url: "", text: "", published_at: "", first_seen_at: "" });
  async function importContent(text: string) {
    setResult(null); setAllErrors(false);
    await action.execute(async () => { setResult(await api<ImportResult>("import", { kind, content: text })); await refresh(); });
  }
  const errors = result?.errors ?? [];
  return <>
    <section className="card flow">
      <div className="card-head"><h2>Import evidence</h2><span className="muted small">{data.articles.length} articles · {format(data.observations_count, 0)} price rows saved</span></div>
      <p className="muted">Into: <strong>{data.workspace === "demo" ? "Demo data (offline)" : data.universe === "live" ? <>My data – real companies (<Term name="LIVE: identifiers" />)</> : "My data – demo companies"}</strong>. Each record keeps when it was published and first seen; saved records are never overwritten.</p>
      <div className="segmented" role="group" aria-label="What to import">{["articles", "prices"].map(value => <button key={value} type="button" disabled={action.busy} aria-pressed={kind === value} onClick={() => { setKind(value); setContent(""); setResult(null); }}>{value === "articles" ? "Articles (JSONL)" : "Market prices (CSV)"}</button>)}</div>
      <form className="stack" inert={action.busy} aria-busy={action.busy} onSubmit={event => { event.preventDefault(); void importContent(content); }}>
        <label className="field"><span>Choose {kind === "articles" ? <Term name="JSONL" /> : <Term name="OHLCV CSV" />} file</span><input type="file" accept={kind === "articles" ? ".jsonl,.json,.txt" : ".csv"} onChange={event => { const file = event.target.files?.[0]; if (file) { void file.text().then(text => { setContent(text); setResult(null); }); } }} /><small>Maximum 8 million characters. Files stay on your device until you import.</small></label>
        <label className="field">Records<textarea required rows={8} value={content} onChange={event => { setContent(event.target.value); setResult(null); }} placeholder={kind === "articles" ? '{"article_id":"LIVE:LOCAL:example","source_url":"https://…","text":"…","published_at":"2020-12-30T10:00:00Z","first_seen_at":"2020-12-30T10:05:00Z"}' : "instrument_id,market_family,timestamp,available_at,open,high,low,close,volume,currency,unit,contract_id"} /><small>{kind === "articles" ? "One JSON object per line. Publication and first-seen times must include a timezone." : "CSV headers: instrument_id, market_family, timestamp, available_at, open, high, low, close, volume, currency, unit; optional contract_id."}</small></label>
        <div className="actions"><Submit busy={action.busy}>Validate and import</Submit><p className="muted small">Good rows are kept even when others fail; every rejected row is listed with its reason.</p></div>
      </form>
      {kind === "articles" && <details className="fold" open={!data.articles.length}><summary>Add one article by hand</summary><form className="stack" inert={action.busy} aria-busy={action.busy} onSubmit={event => { event.preventDefault(); void importContent(JSON.stringify(article)); }}>
        <div className="form-grid">{(["article_id", "source_url", "published_at", "first_seen_at"] as const).map(field => <label className="field" key={field}>{human(field)}<input required value={article[field]} onChange={event => setArticle({ ...article, [field]: event.target.value })} placeholder={field.includes("_at") ? "2020-12-30T10:00:00Z" : field === "article_id" && data.universe === "live" ? "LIVE:LOCAL:unique-id" : undefined} /></label>)}</div>
        <label className="field">Original article text<textarea required rows={5} value={article.text} onChange={event => setArticle({ ...article, text: event.target.value })} /></label>
        <div className="actions"><Submit busy={action.busy}>Save manual article</Submit></div>
      </form></details>}
      <ErrorMessage message={action.error} />
    </section>
    {result && <section className="card flow" aria-live="polite"><div className="card-head"><h2>Import report</h2><Status value={errors.length ? "partial" : "completed"} /></div>
      <p className="verdict">{errors.length ? `${errors.length} ${errors.length === 1 ? "row was" : "rows were"} rejected; ${result.added} saved.` : `${result.added} ${result.added === 1 ? "record" : "records"} saved. No rows were rejected.`}</p>
      {errors.length > 0 && <><ul className="error-list">{(allErrors ? errors : errors.slice(0, 10)).map((error, index) => <li key={index}>{rowError(error, index)}</li>)}</ul>{errors.length > 10 && <button type="button" className="text-button" onClick={() => setAllErrors(value => !value)}>{allErrors ? "Show fewer errors" : `Show all ${errors.length} errors`}</button>}</>}
      {result.warnings.map(text => <div className="alert warning" key={text}>{text}</div>)}
      <JsonView value={result} title="Inspect the raw import report (JSON)" />
      {result.added > 0 && <div className="actions"><Link className="button primary" href={kind === "articles" ? href("analyse") : href("invest")}>{kind === "articles" ? "Analyse imported articles" : "Open Investment Desk"}</Link></div>}
    </section>}
  </>;
}

type SyncReport = { observations_added: number; articles_added: number; network_requests: number; errors: Record<string, unknown>[]; warnings: string[]; article_ids: string[]; decision_time: string; actual_start?: string | null; actual_end?: string | null };

export function ConnectionsPanel({ api, data, refresh, href }: PanelProps) {
  const company = useSearchParams().get("company");
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    company && data.companies.some(row => row.instrument_id === company) ? [company] : []);
  const [news, setNews] = useState(true);
  const [commodities, setCommodities] = useState(true);
  const [days, setDays] = useState(550);
  const [report, setReport] = useState<SyncReport | null>(null);
  const [batch, setBatch] = useState<{ article_id: string; run_id: string | null; status: string; error: string | null }[] | null>(null);
  const action = useAction();
  const canSync = data.workspace === "local" && data.universe === "live" && data.readiness.some(row => row.capability === "market_history" && row.ready);
  const tokenMissing = data.readiness.some(row => row.capability === "market_history" && !row.configured);
  const totalBars = data.companies.reduce((sum, row) => sum + row.bars, 0);
  const blocker = data.workspace === "demo" ? null : data.universe !== "live" ? "Switch to real-company data to refresh provider evidence." : tokenMissing ? "token" : null;
  const latestCandle = data.companies.reduce((latest, company) => company.end && company.end > latest ? company.end : latest, "");
  async function sync() {
    if (!canSync || !recentIds.length || action.busy) return;
    setReport(null); setBatch(null);
    await action.execute(async () => { setReport(await api<SyncReport>("sync/live", { company_ids: recentIds, include_news: news, include_commodities: commodities, lookback_days: days })); await refresh(); });
  }
  return <>
    <section className="card flow">
      <div className="card-head"><h2>Connections</h2><span className="api-state"><i aria-hidden="true" />API connected</span></div>
      {data.workspace === "demo" && <div className="state-card"><strong>You don’t need this page for the demo.</strong><p>It’s only for connecting your own data provider and models. The demo runs offline.</p><div className="actions"><Link className="button secondary" href={href("invest")}>Back to Investment Desk</Link></div></div>}
      <ul className="readiness">{data.readiness.map(row => <li key={row.capability}><div><strong>{row.name}</strong><p className="muted small">{row.reason}</p></div>{row.capability === "technicals" && !totalBars ? <span className="pill neutral">No data yet</span> : <span className={`pill ${row.configured ? "green" : "neutral"}`}>{row.configured ? "Configured" : "Setup needed"}</span>}</li>)}</ul>
      <p className="muted small"><Term name="Configured / Setup needed">Configured</Term> means a setting is present on the server; it does not prove the service works. Keys stay in the server environment and are never shown or entered here.</p>
    </section>
    <section className="card flow">
      <div className="card-head"><h2>Refresh recent prices and news</h2></div>
      <p className="muted">Fetch completed daily candles and recent company news from Upstox. {latestCandle ? `Latest saved candle across companies: ${latestCandle}.` : "No daily candles saved yet."}</p>
      {blocker === "token" ? <div className="state-card"><strong>Upstox token not set.</strong><p>Add <code>UPSTOX_ANALYTICS_TOKEN</code> to the server’s <code>.env</code>, restart the API, then refresh.</p><div className="actions"><button type="button" className="button secondary" onClick={() => { void action.execute(refresh); }}><RefreshCw size={14} aria-hidden="true" />Refresh workspace</button></div></div> : blocker ? <div className="alert warning">{blocker}</div> : null}
      <form className="stack" inert={action.busy} aria-busy={action.busy} onSubmit={event => { event.preventDefault(); void sync(); }}>
        <fieldset className="plain"><legend className="field-legend">Companies to refresh</legend><div className="check-grid">{data.companies.map(company => <label key={company.instrument_id} className="check-label"><input type="checkbox" checked={recentIds.includes(company.instrument_id)} onChange={event => setRecentIds(event.target.checked ? [...recentIds, company.instrument_id] : recentIds.filter(id => id !== company.instrument_id))} />{company.name}</label>)}</div></fieldset>
        <label className="field">Recent-history lookback (calendar days)<input type="number" required min={1} max={3650} value={days} onChange={event => setDays(Number(event.target.value))} /></label>
        <label className="check-label"><input type="checkbox" checked={news} onChange={event => setNews(event.target.checked)} />Also import provider headline/summary news</label>
        <label className="check-label"><input type="checkbox" checked={commodities} onChange={event => setCommodities(event.target.checked)} />Also refresh the reviewed commodity contracts (e.g. MCX crude oil)</label>
        <div className="actions"><button type="submit" className="button primary" disabled={action.busy || !canSync || !recentIds.length}><RefreshCw size={15} aria-hidden="true" />Refresh selected recent evidence</button></div>
      </form>
      <p role="status" className="muted small">{action.busy ? "Working. This may take a moment." : ""}</p>
      <ErrorMessage message={action.error} />
    </section>
    {report && <section className="card flow" aria-live="polite"><div className="card-head"><h2>Provider report</h2><button type="button" className="button secondary" onClick={() => downloadJson(report, "provider-report.json")}><ArrowDownToLine size={15} aria-hidden="true" />Download report</button></div>
      <div className="stat-grid"><StatTile label="Added price rows" value={format(report.observations_added, 0)} /><StatTile label="Added articles" value={format(report.articles_added, 0)} /><StatTile label="Network requests" value={format(report.network_requests, 0)} /></div>
      <p className="muted">Finished <Time value={report.decision_time} />.{!report.errors.length && !report.observations_added && !report.articles_added ? " No new rows were added. Check the saved coverage before refreshing again." : ""}</p>
      {report.errors.length > 0 && <div className="alert warning">
        <p>{report.errors.length} provider or validation errors. The counts above show what was saved.</p>
        {report.errors.some(error => /HTTP (401|403)\b/.test(String(error.message))) && <p>Upstox rejected the credentials or access. Check the token and its permissions, restart the API after updating it, then try again.</p>}
        {report.errors.some(error => /HTTP 429\b/.test(String(error.message))) && <p>Upstox rate-limited the request. Wait before retrying and select fewer companies.</p>}
        <p>Open the coverage report below for the affected instruments and request details.</p>
      </div>}
      <JsonView value={report} title="Inspect actual coverage, limits, warnings and errors (JSON)" />
      {report.article_ids[0] && <div className="actions"><Link className="button secondary" href={href("analyse", { article: report.article_ids[0] })}>Open imported news</Link></div>}
      {report.article_ids.length > 0 && <div className="explain"><div><h3>Separate model batch</h3><p className="muted small">Analyse up to 10 article IDs returned by this refresh, at its completion time.</p></div><button type="button" className="button secondary" disabled={action.busy} onClick={() => { void action.execute(async () => { setBatch(await api("analyse-news", { article_ids: report.article_ids, decision_time: report.decision_time, policy: "slm_delegate", limit: 10 })); await refresh(); }); }}><Play size={15} aria-hidden="true" />Analyse latest synced news (live models)</button></div>}
      {batch !== null && <div className="flow">
        <h3>News analysis results</h3>
        {batch.length ? <ul>{batch.map(item => {
          const article = data.articles.find(row => row.article_id === item.article_id);
          const title = article ? storyHeadline(article) : item.article_id;
          return <li key={item.article_id}>
            {item.run_id ? <Link href={href("results", { tab: "saved", run: item.run_id })}>{title}</Link> : title}
            {" · "}{human(item.status)}{item.error ? ` · ${item.error}` : ""}
          </li>;
        })}</ul> : <p>No articles were analysed. Refresh recent news and try again.</p>}
        <JsonView value={batch} title="Inspect every batch item result (JSON)" />
      </div>}
    </section>}
  </>;
}
