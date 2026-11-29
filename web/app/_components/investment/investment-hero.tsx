"use client";

import dynamic from "next/dynamic";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Clock3, Pause, Play, RefreshCw } from "lucide-react";
import type { InvestmentDesk } from "../../_lib/investment-desk";
import { type Workspace, human, rupees, signedPercent, signedScore, sourceTitle } from "../types";
import { useReducedMotion } from "../use-reduced-motion";
import SplitText from "../react-bits/SplitText/SplitText";
import DecryptedText from "../react-bits/DecryptedText/DecryptedText";
import CountUp from "../react-bits/CountUp/CountUp";
import type { ClickSparkHandle } from "../react-bits/ClickSpark/ClickSpark";
import styles from "./investment-hero.module.css";

const LightRays = dynamic(() => import("../react-bits/LightRays/LightRays"), { ssr: false });
const ClickSpark = dynamic(() => import("../react-bits/ClickSpark/ClickSpark"), { ssr: false });
const cutoffClock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata",
});

export function MarketTicker({ companies }: { companies: Workspace["companies"] }) {
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const logos = useMemo(() => companies
    .filter(company => company.latest_close != null && Number.isFinite(company.latest_close))
    .map(company => {
      const change = company.latest_change;
      const direction = change == null || change === 0 ? undefined : change > 0 ? "up" : "down";
      const Icon = direction === "up" ? ArrowUpRight : ArrowDownRight;
      return { node: <span className={styles.quote}>
        <strong>{company.trading_symbol ?? company.instrument_id.split(":").at(-1)}</strong>
        <span>{rupees(company.latest_close, 2)}</span>
        {change != null && <span className={styles.change} data-direction={direction}>
          {direction && <Icon size={14} aria-hidden="true" />}{signedPercent(change)}
        </span>}
      </span> };
    }), [companies]);
  return <section className={styles.ticker} aria-label="Latest saved NSE closes">
    <span className={styles.tickerLabel}>NSE closes</span>
    {logos.length ? <>
      <div className={styles.loop}>
        {paused || reduced ? <div className={styles.staticQuotes} role="region" aria-label="Saved prices" tabIndex={0}>
          {logos.map((item, index) => <div key={index}>{item.node}</div>)}
        </div> : <div className={styles.marquee} role="region" aria-label="Saved prices">
          {/* Two identical rows scroll by half the track width, so the loop is seamless. */}
          {[0, 1].map(copy => <ul key={copy} className={styles.marqueeRow} aria-hidden={copy === 1 ? true : undefined}>
            {logos.map((item, index) => <li key={index}>{item.node}</li>)}
          </ul>)}
        </div>}
      </div>
      {!reduced && <button type="button" className={styles.tickerToggle} onClick={() => setPaused(value => !value)}
        aria-label={paused ? "Play price ticker" : "Pause price ticker"} title={paused ? "Play price ticker" : "Pause price ticker"}>
        {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
      </button>}
    </> : <span className={styles.noQuotes}>No closes saved yet</span>}
  </section>;
}

type HeroProps = {
  articles: Workspace["articles"];
  desk: InvestmentDesk | null;
  cutoffInput: string;
  pending: boolean;
  includeNews: boolean;
  error: string;
  onCutoffChange: (value: string) => void;
  onIncludeNews: (value: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function InvestmentHero({ articles, desk, cutoffInput, pending, includeNews, error, onCutoffChange, onIncludeNews, onSubmit }: HeroProps) {
  const reduced = useReducedMotion();
  const spark = useRef<ClickSparkHandle>(null);
  const asOf = desk?.asOf;
  const latest = useMemo(() => {
    if (!asOf) return null;
    const cutoff = Date.parse(asOf);
    return articles.reduce<Workspace["articles"][number] | null>((newest, article) => {
      const published = Date.parse(article.published_at);
      const available = Date.parse(article.first_seen_at);
      if (!(published <= cutoff && available <= cutoff)) return newest;
      return !newest || published > Date.parse(newest.published_at) ? article : newest;
    }, null);
  }, [articles, asOf]);
  const title = asOf ? `What could be known at ${cutoffClock.format(new Date(asOf))} IST?` : "What could be known at this cutoff?";
  const headline = latest ? latest.story_title || sourceTitle(latest.text, 140).title : "";
  const top = desk?.candidates.find(candidate => candidate.shortlisted);
  const stages = desk?.workflow?.stages ?? [];
  const score = top?.score;
  return <section className={styles.hero} aria-label="Point-in-time investment research">
    <div className={styles.rays} aria-hidden="true">{!reduced && <LightRays raysOrigin="top-right" raysColor="#A9BCFA"
      raysSpeed={0.35} lightSpread={0.82} rayLength={2.2} rayDensity={0.64} intensity={0.65}
      followMouse={false} mouseInfluence={0} cursorShadow={false} clickPulse={false} intro={false} maxDevicePixelRatio={1} />}</div>
    <div className={styles.heroContent}>
      <div className={styles.heading}>
        {reduced ? <h1>{title}</h1> : <SplitText text={title} tag="h1" splitType="words"
          effect="rise" delay={22} duration={0.52} trigger="load" hoverEffect="none" textAlign="left" />}
        <p>Screen Indian equities using news and market evidence available at the time you choose.</p>
      </div>
      <div className={styles.signalStrip} aria-label="Screening inputs and result">
        <div className={styles.headline}>
          <span>Latest eligible headline</span>
          {headline ? <strong>{reduced ? headline : <DecryptedText key={latest?.article_id} text={headline}
            animateOn="view" sequential speed={8} effect="fade" />}</strong>
            : <strong>{pending ? "Checking available news…" : "No headline available at this cutoff"}</strong>}
        </div>
        <ArrowRight size={15} className={styles.flowArrow} aria-hidden="true" />
        <ol className={styles.stageStrip} aria-label="Screening stages">
          {stages.map(stage => <li key={stage.key} data-status={stage.status}>
            <i aria-hidden="true" /><span>{stage.name.replace(/ agent$/i, "")}<small>{human(stage.status)}</small></span>
          </li>)}
          {!stages.length && <li>{pending ? "Waiting for the workflow trace…" : "Workflow trace unavailable"}</li>}
        </ol>
        <ArrowRight size={15} className={styles.flowArrow} aria-hidden="true" />
        <div className={styles.topScore}>
          <span>Top evidence score</span>
          <strong>{score == null ? "—" : reduced ? signedScore(score) : <CountUp key={score}
            to={score} decimals={2} duration={0.7} prefix={score > 0 ? "+" : ""} trigger="load" />}</strong>
        </div>
      </div>
      <form className={styles.form} onSubmit={onSubmit}>
        <label className={styles.cutoff}><span><Clock3 size={15} aria-hidden="true" /> Evidence cutoff (IST)</span>
          <input type="datetime-local" step="1" required value={cutoffInput} aria-invalid={Boolean(error)}
            aria-describedby={error ? "cutoff-error" : undefined} onChange={event => onCutoffChange(event.target.value)} />
        </label>
        <div className={styles.submit}>
          {!reduced && <div className={styles.spark} aria-hidden="true"><ClickSpark ref={spark} sparkColor="#F2A93B" sparkCount={7}
            sparkRadius={22} shape="streak" duration={360} /></div>}
          <button type="submit" className="button primary" disabled={pending} onClick={() => spark.current?.spark()}>
            <RefreshCw size={15} aria-hidden="true" />Run screen
          </button>
        </div>
        <label className={styles.policy}><input type="checkbox" checked={includeNews} onChange={event => onIncludeNews(event.target.checked)} />Include global policy news</label>
      </form>
      {error && <p id="cutoff-error" className={styles.error} role="alert">{error}</p>}
    </div>
  </section>;
}
