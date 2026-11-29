"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Clock3, RefreshCw } from "lucide-react";
import { defaultInvestmentCutoff, loadInvestmentDesk, type InvestmentDesk as Desk } from "../../_lib/investment-desk";
import { InvestmentDesk } from "./investment-desk";
import { InvestmentInspector } from "./investment-inspector";
import { PriceOutlook, type Outlook } from "./price-outlook";
import type { Href } from "../research-app";
import type { Api, Workspace } from "../types";
import styles from "./investment-workspace.module.css";

type Request = { cutoff: string | null; includeNews?: boolean };
type Result<T> = { request: Request; workspace: Workspace; value: T | null; error: string };
const noRequest: Request = { cutoff: null };
const indiaOffsetMs = 330 * 60_000;

function istInput(iso: string) {
  return new Date(Date.parse(iso) + indiaOffsetMs).toISOString().slice(0, 19);
}

function failure(reason: unknown) {
  return reason instanceof Error ? reason.message : "The research service did not return a result.";
}

export default function InvestmentWorkspace({ api, data, href, onDemo, demoBusy }: {
  api: Api; data: Workspace; href: Href; onDemo: () => void; demoBusy: boolean;
}) {
  const defaultCutoff = useMemo(() => defaultInvestmentCutoff(data), [data]);
  const [cutoffInput, setCutoffInput] = useState<string | null>(null);
  const [request, setRequest] = useState<Request>(noRequest);
  const [includeNews, setIncludeNews] = useState(false);
  const [deskState, setDesk] = useState<Result<Desk> | null>(null);
  const [outlookState, setOutlook] = useState<Result<Outlook> | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [inputError, setInputError] = useState("");
  const cutoff = request.cutoff ?? defaultCutoff;

  useEffect(() => {
    let active = true;
    const evidence = request === noRequest ? Promise.resolve(data) : api<Workspace>("workspace");
    evidence.then(next => loadInvestmentDesk(api, next, cutoff, request.includeNews)).then(
      value => { if (active) setDesk({ request, workspace: data, value, error: "" }); },
      error => { if (active) setDesk({ request, workspace: data, value: null, error: failure(error) }); },
    );
    api<Outlook>("price-outlook", { as_of: cutoff }).then(
      value => { if (active) setOutlook({ request, workspace: data, value, error: "" }); },
      error => { if (active) setOutlook({ request, workspace: data, value: null, error: failure(error) }); },
    );
    return () => { active = false; };
  }, [api, cutoff, data, request]);

  const screen = deskState?.request === request && deskState.workspace === data ? deskState : null;
  const price = outlookState?.request === request && outlookState.workspace === data ? outlookState : null;
  const desk = screen?.value ?? null;
  const current = desk?.candidates.find(row => row.companyId === selection) ?? desk?.candidates[0];
  const activeCompanyId = current?.companyId ?? null;
  const activeCutoff = cutoffInput ?? istInput(defaultCutoff);
  const pending = screen === null || price === null;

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

  return <div className={styles.workspace}>
    <InvestmentDesk desk={desk} loading={!screen} error={screen?.error} selectedCompanyId={activeCompanyId}
      onSelect={setSelection} onInspect={inspect} onRefresh={() => setRequest({ cutoff, includeNews: request.includeNews })}
      controls={<div className={styles.controls}>
        <form className={styles.screenForm} onSubmit={screenAtCutoff}>
          <label><span><Clock3 size={14} aria-hidden="true" />Evidence cutoff (IST)</span>
            <input type="datetime-local" step="1" required value={activeCutoff}
              onChange={event => { setCutoffInput(event.target.value); setInputError(""); }} />
          </label>
          {data.workspace === "local" && data.universe === "live" && <label className={styles.newsOption}>
            <input type="checkbox" checked={includeNews} onChange={event => setIncludeNews(event.target.checked)} />
            <span>Include global policy news</span>
          </label>}
          <button type="submit" className="button primary" disabled={pending}>
            <RefreshCw size={15} aria-hidden="true" />Run screen
          </button>
        </form>
        <div className={styles.dataLinks}>
          {data.workspace !== "demo" && data.observations_count === 0 &&
            <Link href={href("settings", { tab: "connections" })}>Set up research data</Link>}
          {data.workspace === "demo" && !data.articles.some(article => article.article_id.startsWith("syn-invest-")) &&
            <button type="button" className="button secondary" disabled={demoBusy} onClick={onDemo}>
              {demoBusy ? "Loading demo…" : "Load synthetic demo"}
            </button>}
        </div>
        {inputError && <p className={styles.error} role="alert">{inputError}</p>}
      </div>} />
    <PriceOutlook outlook={price?.value ?? null} desk={desk} error={price?.error} loading={!price} activeCompanyId={activeCompanyId} />
    <InvestmentInspector desk={desk} selectedCompanyId={activeCompanyId} api={api} href={href} loading={!screen} />
  </div>;
}
