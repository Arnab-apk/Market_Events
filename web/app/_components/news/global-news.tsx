"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Globe2, RefreshCw } from "lucide-react";
import { matchesNewsInterests, sanitizeNewsInterests, STOCK_INTERESTS } from "../../_lib/news-interests";
import type { Href } from "../research-app";
import type { Api } from "../types";
import { Time } from "../ui";
import { FadeContent } from "../motion/fade-content";
import styles from "./global-news.module.css";

type Story = { title: string; url: string; source: string; region: string; published_at: string; topic: string; mentioned?: string[] };
type Channel = { name: string; why: string; check: string; watch: string[] };
type News = {
  checked_at: string;
  stories: Story[];
  channels: Record<string, Channel>;
  sources: { name: string; region: string; status: "current" | "stale" | "unavailable"; latest: string | null }[];
};

const states = { current: "Current", stale: "No recent dated items", unavailable: "Unavailable" };
const interestKey = "market-events-stock-interests";

function readInterests() {
  try { return localStorage.getItem(interestKey); } catch { return null; }
}

function watchInterests(onChange: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === interestKey || event.key === null) onChange();
  };
  window.addEventListener("storage", listener);
  window.addEventListener(interestKey, onChange);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(interestKey, onChange);
  };
}

function decodeInterests(saved: string | null) {
  try { return sanitizeNewsInterests(JSON.parse(saved ?? "[]")); } catch { return []; }
}

function InterestPicker({ interests, hasChoice, onChange }: { interests: string[]; hasChoice: boolean; onChange: (ids: string[]) => void }) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const selected = draft ?? interests;
  const editing = draft !== null || !hasChoice;

  function save(ids: string[]) {
    onChange(ids);
    setDraft(null);
  }

  if (!editing) return <div className={styles.interestSummary}>
    <p>{interests.length ? STOCK_INTERESTS.filter(item => interests.includes(item.id)).map(item => item.label).join(" · ") : "All stock interests"}</p>
    <button type="button" className="button secondary" onClick={() => setDraft(interests)}>Edit stock interests</button>
  </div>;

  return <form className={styles.interestForm} onSubmit={event => { event.preventDefault(); save(selected); }}>
    <fieldset>
      <legend>What types of stocks interest you?</legend>
      <p>Choose the sectors you want to follow. Your selection is saved in this browser.</p>
      <div className={styles.interestChoices}>{STOCK_INTERESTS.map(interest => <label key={interest.id}>
        <input type="checkbox" checked={selected.includes(interest.id)} onChange={event =>
          setDraft(event.target.checked ? [...selected, interest.id] : selected.filter(id => id !== interest.id))} />
        {interest.label}
      </label>)}</div>
    </fieldset>
    <div className={styles.interestActions}>
      <button type="submit" className="button primary" disabled={!selected.length}>Apply interests</button>
      <button type="button" className="button secondary" onClick={() => save([])}>Show all news</button>
    </div>
  </form>;
}

export default function GlobalNews({ api, href }: { api: Api; href: Href }) {
  const [news, setNews] = useState<News | null>(null);
  const [request, setRequest] = useState(0);
  const [completed, setCompleted] = useState(-1);
  const [error, setError] = useState("");
  const [topic, setTopic] = useState("");
  const [region, setRegion] = useState("");
  const [selection, setSelection] = useState("");
  const savedInterests = useSyncExternalStore(watchInterests, readInterests, () => null);
  const [localInterests, setLocalInterests] = useState<string[] | null>(null);
  const interests = localInterests ?? decodeInterests(savedInterests);

  useEffect(() => {
    let active = true;
    api<News>("global-news").then(value => {
      if (!active) return;
      setNews(value);
      setError("");
      setCompleted(request);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof Error ? reason.message : "The feed could not be loaded.");
      setCompleted(request);
    });
    return () => { active = false; };
  }, [api, request]);

  const pending = completed !== request;
  const visible = news?.stories.filter(item => (!topic || item.topic === topic) && (!region || item.region === region) &&
    matchesNewsInterests(item, interests, news.channels[item.topic]?.watch)) ?? [];
  const selected = visible.find(item => item.url === selection) ?? visible[0];
  const channel = selected && news?.channels[selected.topic];
  const regions = [...new Set(news?.sources.map(item => item.region))].sort();
  const current = news?.sources.filter(item => item.status === "current").length ?? 0;
  return <div className={styles.page}>
    <header className={styles.hero}>
      <div>
        <div className={styles.kicker}><Globe2 size={16} aria-hidden="true" /> Market brief</div>
        <h1>Global news</h1>
        <p>Follow world events that could affect Indian stocks. Check the source, the possible impact and what prices are doing.</p>
      </div>
      <button className="button primary" type="button" disabled={pending} onClick={() => setRequest(request + 1)}>
        <RefreshCw className={pending ? "spin" : undefined} size={16} aria-hidden="true" />
        {pending ? "Checking sources…" : "Check for updates"}
      </button>
    </header>
    <InterestPicker interests={interests} hasChoice={savedInterests !== null || localInterests !== null} onChange={ids => {
      try {
        localStorage.setItem(interestKey, JSON.stringify(ids));
        window.dispatchEvent(new Event(interestKey));
      } catch { setLocalInterests(ids); }
      setTopic("");
      setRegion("");
    }} />
    {error && <p className={styles.notice} role="alert">{error}{news && " Showing the last loaded bulletin."}</p>}
    {!news && pending && <p className={styles.notice} role="status">Loading public headlines…</p>}
    {news && <>
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <label>Topic
            <select value={topic} onChange={event => setTopic(event.target.value)}>
              <option value="">All topics</option>
              {Object.entries(news.channels).map(([value, group]) => <option key={value} value={value}>{group.name}</option>)}
            </select>
          </label>
          <label>Source coverage
            <select value={region} onChange={event => setRegion(event.target.value)}>
              <option value="">All coverage</option>
              {regions.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        </div>
        <p>{current} of {news.sources.length} sources current · Checked <Time value={news.checked_at} /></p>
      </div>
      {selected && channel ? <div className={styles.board}>
        <section aria-label="Latest headlines" className={styles.headlines}>
          <h2>Latest headlines</h2>
          <ul>
            {visible.map(story => <li key={story.url}>
              <button className={styles.story} type="button" aria-pressed={selected.url === story.url} onClick={() => setSelection(story.url)}>
                <span>{story.source} <span aria-hidden="true">·</span> <Time value={story.published_at} /></span>
                <strong>{story.title}</strong>
                <span>{news.channels[story.topic]?.name}</span>
              </button>
            </li>)}
          </ul>
        </section>
        <FadeContent key={selected.url}><section className={styles.detail} aria-label="Potential NSE impact">
          <div className={styles.topic}>{channel.name}</div>
          <h2>{selected.title}</h2>
          <a className={styles.link} href={selected.url} target="_blank" rel="noreferrer">
            Open original at {selected.source} <ArrowUpRight size={15} aria-hidden="true" />
          </a>
          <dl>
            <div><dt>How it could reach the NSE</dt><dd>{channel.why}</dd></div>
            <div><dt>What to check next</dt><dd>{channel.check}</dd></div>
            {!!selected.mentioned?.length && <div><dt>Companies named in this headline</dt><dd>{selected.mentioned.join(", ")}</dd></div>}
          </dl>
          <h3>Stocks and indices to watch</h3>
          <ul className={styles.tickers}>{channel.watch.map(symbol => <li key={symbol}>{symbol}</li>)}</ul>
          <p className={styles.note}>These watchlist links come from the headline’s topic. A company-specific trade needs its own evidence.</p>
          <Link className="button secondary" href={href("invest", { workspace: "local", universe: "live" })}>
            Open the real-company desk <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section></FadeContent>
      </div> : <p className={styles.notice} role="status">
        {news.stories.length ? "No headlines match your selected interests and filters." : "No recent headlines are available from the public sources."}
      </p>}
      <details className={styles.sources}>
        <summary>Source status</summary>
        <ul>{news.sources.map(source => <li key={source.name}>
          <strong>{source.name}</strong><span>{source.region} · {states[source.status]}{source.latest && <> · <Time value={source.latest} /></>}</span>
        </li>)}</ul>
      </details>
    </>}
  </div>;
}
