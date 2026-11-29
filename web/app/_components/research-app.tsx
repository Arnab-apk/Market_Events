"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Layers3, LoaderCircle, Settings } from "lucide-react";
import { LIVE_SCOPE, normalizeView, researchHref, type View } from "./routes";
import { type Api, type Workspace, human } from "./types";
import { ConnectionsPanel, EventsPanel, ImportsPanel, SavedPanel, ComparisonsPanel } from "./workspace";
import AppearancePicker from "./theme-toggle";
import { GlossaryList, friendlyError } from "./ui";
import { SubTabs } from "./simple-ui";
import PillNav from "./react-bits/PillNav/PillNav";
import { DataStatus, RefreshSchedule } from "./data-status";

const InvestmentWorkspace = dynamic(() => import("./investment/investment-workspace"));
const GlobalNews = dynamic(() => import("./news/global-news"));

const TABS = [
  { id: "invest", label: "Invest" },
  { id: "news", label: "News" },
  { id: "analyse", label: "Analyse" },
  { id: "results", label: "Evidence" },
].map(({ id, label }) => ({ href: researchHref(id), label }));

const SUBTABS = {
  results: [["saved", "Saved runs"], ["compare", "Compare methods"]],
  settings: [["import", "Import data"], ["connections", "Connections"], ["appearance", "Appearance"]],
} as const;

export default function ResearchApp({ readOnly }: { readOnly: boolean }) {
  const parameters = useSearchParams();
  const { view, tab } = normalizeView(parameters.get("view"), parameters.get("tab"));
  const visibleTab = readOnly && view === "settings" && tab !== "glossary" ? "appearance" : tab;
  return <WorkspaceShell view={view} tab={visibleTab} term={parameters.get("term") || ""} readOnly={readOnly} />;
}

export type Href = typeof researchHref;
export type PanelProps = { api: Api; data: Workspace; refresh: () => Promise<void>; href: Href; tab?: string; readOnly: boolean };

const api: Api = async <T,>(endpoint: string, body?: unknown): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(`/api/research/${endpoint}?${new URLSearchParams(LIVE_SCOPE)}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch { throw new Error(friendlyError("Failed to fetch")); }
  const result = await response.json().catch(() => {
    throw new Error("The research API returned an unreadable response. Try again.");
  });
  if (!response.ok) {
    const detail = result.detail;
    const raw = Array.isArray(detail) ? detail.map((e: { msg: string; loc?: string[] }) => `${e.loc?.slice(1).join(".") || "Request"}: ${e.msg}`).join("; ") : detail || "The request failed";
    throw new Error(friendlyError(raw));
  }
  return result as T;
};

function WorkspaceShell({ view, tab, term, readOnly }: { view: View; tab: string; term: string; readOnly: boolean }) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsWorkspace = view !== "news";
  const href = researchHref;
  const refresh = useCallback(async () => {
    setData(await api<Workspace>("workspace"));
    setError("");
  }, []);
  useEffect(() => {
    if (!needsWorkspace) return;
    let active = true;
    api<Workspace>("workspace").then(next => {
      if (active) { setData(next); setError(""); }
    }).catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [needsWorkspace]);
  const reload = () => { setBusy(true); refresh().catch(reason => setError(reason.message)).finally(() => setBusy(false)); };
  const props: PanelProps | null = data ? { api, data, refresh, href, tab, readOnly } : null;
  const subTabs = (id: keyof typeof SUBTABS, label: string, vertical = false) => <SubTabs label={label} current={tab} vertical={vertical}
    tabs={SUBTABS[id].filter(([value]) => !readOnly || id !== "settings" || value === "appearance")
      .map(([value, text]) => ({ id: value, label: text, href: href(id, { tab: value }) }))} />;

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="topbar"><div className="topbar-inner">
      <Link className="brand" href={href("invest")}><span className="brand-mark" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l5-6 4 4 8-10M15 5h5v5" /></svg></span><span>Market Events</span></Link>
      <PillNav className="desk-nav" ariaLabel="Main" items={TABS} activeHref={href(view)} linkComponent={Link}
        theme="dark" surface="none" collapse="never" size="sm" intro={false} hoverEffect="fill"
        highlightColor="#F2A93B" highlightTextColor="#101B33" textColor="#E6EBF6" />
      <div className="topbar-tools">
        <Link className="icon-button settings-button" href={href("settings")} aria-label="Settings" title="Settings" aria-current={view === "settings" ? "page" : undefined}><Settings size={19} aria-hidden="true" /></Link>
      </div>
    </div></header>
    <DataStatus api={api} readOnly={readOnly} />
    {needsWorkspace && error && <div className="api-alert" role="alert"><p><strong>Could not open the research workspace.</strong> {error}</p><button type="button" className="button secondary" onClick={reload} disabled={busy}>{busy ? "Retrying…" : "Retry"}</button></div>}
    <main id="main-content" className="content" data-view={view} tabIndex={-1}>
      {view === "news" && <GlobalNews api={api} href={href} />}
      {needsWorkspace && !data && !error && <div className="loading-state" role="status"><LoaderCircle className="spin" size={24} aria-hidden="true" /><p>Opening the research workspace…</p></div>}
      {data && props && <>
        {view === "invest" && <InvestmentWorkspace api={api} data={data} href={href} readOnly={readOnly} />}
        {view === "analyse" && <EventsPanel {...props} />}
        {view === "results" && <div className="view-stack">
          <PageTitle title="Evidence" description="Inspect saved decisions, source records and model comparisons." />
          {subTabs("results", "Evidence sections")}
          {tab === "compare" ? <ComparisonsPanel {...props} /> : <SavedPanel {...props} />}
        </div>}
        {view === "settings" && <div className="view-stack">
          <PageTitle title="Settings" description={readOnly ? <RefreshSchedule /> : "Manage research data, connections and appearance."} />
          <div className="settings-layout">
            <aside className="settings-nav">{subTabs("settings", "Settings sections", true)}</aside>
            <div className="settings-body">
              {!readOnly && tab === "import" && <ImportsPanel {...props} />}
              {!readOnly && tab === "connections" && <ConnectionsPanel {...props} />}
              {tab === "glossary" && <section className="card" aria-labelledby="glossary-title"><h2 id="glossary-title">Glossary</h2><p className="muted section-note">Underlined terms on other pages show the same definitions on hover or focus.</p><GlossaryList key={term} initial={term} /></section>}
              {tab === "appearance" && <section className="card" aria-labelledby="appearance-title"><h2 id="appearance-title">Appearance</h2><p className="muted section-note">Your choice is saved in this browser.</p><AppearancePicker /></section>}
            </div>
          </div>
        </div>}
      </>}
    </main>
  </div>;
}

function PageTitle({ title, description }: { title: string; description: ReactNode }) {
  return <div className="page-title"><h1>{title}</h1><p>{description}</p></div>;
}

export function Empty({ title, description, action }: { title: string; description: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><Layers3 size={24} aria-hidden="true" /><h3>{title}</h3><p>{description}</p>{action}</div>;
}
export function JsonView({ value, title = "Inspect retained data" }: { value: unknown; title?: string }) {
  return <details className="json-view"><summary>{title}</summary><pre>{JSON.stringify(value, null, 2)}</pre></details>;
}
export function Status({ value }: { value: string }) {
  return <span className={`pill ${["completed", "positive", "explanation_completed", "validated"].includes(value) ? "green" : ["failed", "negative", "invalid", "explanation_failed"].includes(value) ? "red" : "neutral"}`}>{human(value)}</span>;
}
