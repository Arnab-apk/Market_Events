"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { loadInvestmentDesk, type InvestmentDesk as Desk } from "../../_lib/investment-desk";
import { InvestmentDesk } from "./investment-desk";
import { InvestmentHero, MarketTicker } from "./investment-hero";
import { InvestmentInspector } from "./investment-inspector";
import { PriceOutlook, type Outlook } from "./price-outlook";
import type { Href } from "../research-app";
import type { Api, Workspace } from "../types";
import { RefreshSchedule } from "../data-status";
import SpotlightCard from "../react-bits/SpotlightCard/SpotlightCard";
import styles from "./investment-workspace.module.css";

type Request = { cutoff: string; includeNews: boolean };
type Result<T> = { request: Request; value: T | null; error: string };
const indiaOffsetMs = 330 * 60_000;

function istInput(iso: string) {
  return new Date(Date.parse(iso) + indiaOffsetMs).toISOString().slice(0, 19);
}

function failure(reason: unknown) {
  return reason instanceof Error ? reason.message : "The research service did not return a result.";
}

export default function InvestmentWorkspace({ api, data, href, readOnly }: { api: Api; data: Workspace; href: Href; readOnly: boolean }) {
  const [cutoffInput, setCutoffInput] = useState<string | null>(null);
  const [request, setRequest] = useState<Request>(() => ({ cutoff: new Date().toISOString(), includeNews: false }));
  const [includeNews, setIncludeNews] = useState(false);
  const [deskState, setDesk] = useState<Result<Desk> | null>(null);
  const [outlookState, setOutlook] = useState<Result<Outlook> | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [inputError, setInputError] = useState("");

  useEffect(() => {
    let active = true;
    loadInvestmentDesk(api, data, request.cutoff, request.includeNews).then(
      value => { if (active) setDesk({ request, value, error: "" }); },
      error => { if (active) setDesk({ request, value: null, error: failure(error) }); },
    );
    api<Outlook>("price-outlook", { as_of: request.cutoff }).then(
      value => { if (active) setOutlook({ request, value, error: "" }); },
      error => { if (active) setOutlook({ request, value: null, error: failure(error) }); },
    );
    return () => { active = false; };
  }, [api, data, request]);

  const screen = deskState?.request === request ? deskState : null;
  const price = outlookState?.request === request ? outlookState : null;
  const desk = screen?.value ?? null;
  const current = desk?.candidates.find(row => row.companyId === selection) ?? desk?.candidates[0];
  const activeCompanyId = current?.companyId ?? null;
  const activeCutoff = cutoffInput ?? istInput(request.cutoff);

  function screenAtCutoff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const time = Date.parse(`${activeCutoff}+05:30`);
    if (!Number.isFinite(time) || time > Date.now()) {
      setInputError("Choose an evidence cutoff at or before the current time.");
      return;
    }
    setInputError("");
    setRequest({ cutoff: new Date(time).toISOString(), includeNews });
  }

  function inspect(companyId?: string) {
    if (companyId) setSelection(companyId);
    const panel = document.getElementById("pipeline-inspector");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start" });
  }

  const retry = () => setRequest({ ...request });
  const refreshLink = readOnly ? null : <Link className="button secondary" href={href("settings", { tab: "connections" })}>Refresh live data</Link>;

  return <div className={styles.workspace}>
    <MarketTicker companies={data.companies} />
    <InvestmentHero articles={data.articles} desk={desk} cutoffInput={activeCutoff} pending={!screen}
      includeNews={includeNews} error={inputError} onCutoffChange={value => { setCutoffInput(value); setInputError(""); }}
      onIncludeNews={setIncludeNews} onSubmit={screenAtCutoff} />
    {data.observations_count === 0 && <aside className={styles.dataNotice}>
      <p>No prices have been saved yet. {readOnly ? <RefreshSchedule /> : "Refresh live market data to populate the desk."}</p>{refreshLink}
    </aside>}
    <InvestmentDesk desk={desk} loading={!screen} error={screen?.error} selectedCompanyId={activeCompanyId}
      onSelect={setSelection} onInspect={inspect} onRefresh={retry}
      emptyAction={readOnly ? <p><RefreshSchedule /></p> : data.articles.length
        ? <Link className="button secondary" href={href("analyse")}>Analyse an article</Link>
        : refreshLink}
      inspector={<SpotlightCard className={styles.inspectorCard} spotlightColor="rgba(130, 150, 210, 0.16)" intensity={0.32} ambient={false} grain={0}>
        <InvestmentInspector desk={desk} selectedCompanyId={activeCompanyId} api={api} href={href} loading={!screen} />
      </SpotlightCard>} />
    <PriceOutlook outlook={price?.value ?? null} desk={desk} error={price?.error} loading={!price}
      activeCompanyId={activeCompanyId} onRetry={retry} />
  </div>;
}
