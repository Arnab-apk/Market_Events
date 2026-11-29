"use client";

// The shell scopes research requests to the active workspace. The global news feed is independent.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Layers3, LoaderCircle, Settings } from "lucide-react";
import { Api, Scope, Workspace, human } from "./types";
import { ConnectionsPanel, EventsPanel, ImportsPanel, SavedPanel, ComparisonsPanel } from "./workspace";
import AppearancePicker from "./theme-toggle";
import { GlossaryList, friendlyError } from "./ui";
import { SubTabs, Toast } from "./simple-ui";
import { normalizeView, type View } from "./routes";

const InvestmentWorkspace = dynamic(() => import("./investment/investment-workspace"));
const GlobalNews = dynamic(() => import("./news/global-news"));

const TABS: { id: View; label: string }[] = [
  { id: "invest", label: "Invest" },
  { id: "news", label: "News" },
  { id: "analyse", label: "Analyse" },
  { id: "results", label: "Evidence" },
];
const WORKSPACES = [
  { value: "demo:demo", label: "Demo data" },
  { value: "local:live", label: "Real-company data" },
];
const SUBTABS = {
  results: [["saved", "Saved runs"], ["compare", "Compare methods"]],
  settings: [["import", "Import data"], ["connections", "Connections"], ["appearance", "Appearance"]],
} as const;

export default function ResearchApp() {
  const parameters = useSearchParams();
  // Held above the keyed shell so a notice survives switching into the demo workspace.
  const [notice, setNotice] = useState("");
  const route = normalizeView(parameters.get("view"), parameters.get("tab"));
  const demo = parameters.get("workspace") === "demo" ||
    (!parameters.has("workspace") && !parameters.has("universe") && route.view === "invest");
  const scope: Scope = {
    workspace: demo ? "demo" : "local",
    universe: demo || parameters.get("universe") === "demo" ? "demo" : "live",
  };
  return <WorkspaceShell key={`${scope.workspace}:${scope.universe}`} scope={scope} view={route.view} tab={route.tab} term={parameters.get("term") || ""} notice={notice} setNotice={setNotice} />;
}

export type Href = (view: string, extra?: Record<string, string>) => string;
export type PanelProps = { api: Api; data: Workspace; refresh: () => Promise<void>; href: Href; tab?: string };

function WorkspaceShell({ scope, view, tab, term, notice, setNotice }: { scope: Scope; view: View; tab: string; term: string; notice: string; setNotice: (value: string) => void }) {
  const { workspace, universe } = scope;
  const router = useRouter();
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsWorkspace = view !== "news";
  const api: Api = useCallback(async <T,>(endpoint: string, body?: unknown): Promise<T> => {
    const query = new URLSearchParams({ workspace, universe });
    let response: Response;
    try {
      response = await fetch(`/api/research/${endpoint}?${query}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store",
      });
    } catch { throw new Error(friendlyError("Failed to fetch")); }
    const result = await response.json().catch(() => ({ detail: "The research API returned an unreadable response. Check the server log and retry." }));
    if (!response.ok) {
      const detail = result.detail;
      const raw = Array.isArray(detail) ? detail.map((e: { msg: string; loc?: string[] }) => `${e.loc?.slice(1).join(".") || "Request"}: ${e.msg}`).join("; ") : detail || "The request failed";
      throw new Error(friendlyError(raw));
    }
    return result as T;
  }, [workspace, universe]);
  const refresh = useCallback(async () => {
    const next = await api<Workspace>("workspace");
    setData(next);
    setError("");
  }, [api]);
  useEffect(() => {
    if (!needsWorkspace) return;
    let active = true;
    api<Workspace>("workspace").then(next => { if (active) setData(next); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [api, needsWorkspace]);
  const dismiss = useCallback(() => setNotice(""), [setNotice]);
  const link = (target: string, to: Scope, extra?: Record<string, string>) => `/?${new URLSearchParams({ view: target, workspace: to.workspace, universe: to.universe, ...extra })}`;
  const href: Href = (target, extra) => link(target, scope, extra);
  const demoHref: Href = (target, extra) => link(target, { workspace: "demo", universe: "demo" }, extra);
  async function loadDemo() {
    setBusy(true); setError("");
    try {
      await api("investment-demo", {});
      if (scope.workspace === "demo") await refresh();
      router.push(demoHref("invest"));
      setNotice("Synthetic research workspace loaded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Demo could not be loaded"); }
    finally { setBusy(false); }
  }
  const reload = () => { setBusy(true); refresh().catch(reason => setError(reason.message)).finally(() => setBusy(false)); };
  const props: PanelProps | null = data ? { api, data, refresh, href, tab } : null;
  const demo = scope.workspace === "demo";
  const unreachable = /Can't reach the research engine/.test(error);
  const subTabs = (id: keyof typeof SUBTABS, label: string, vertical = false) => <SubTabs label={label} current={tab} vertical={vertical}
    tabs={SUBTABS[id].map(([value, text]) => ({ id: value, label: text, href: href(id, { tab: value }) }))} />;

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="topbar"><div className="topbar-inner">
      <Link className="brand" href={href("invest")}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l5-6 4 4 8-10" /></svg><span>marketevents</span><span className="sr-only"> investment desk</span></Link>
      <nav className="main-tabs" aria-label="Main">{TABS.map(item => <Link key={item.id} href={href(item.id)} aria-current={view === item.id ? "page" : undefined}>{item.label}</Link>)}</nav>
      <div className="topbar-tools">
        {view !== "news" && <label className="workspace-select"><span className="sr-only">Data</span><select disabled={busy} value={`${workspace}:${universe}`} onChange={event => {
          const [next, nextUniverse] = event.target.value.split(":") as [Scope["workspace"], Scope["universe"]];
          router.push(link(view, { workspace: next, universe: nextUniverse }, tab ? { tab } : undefined));
        }}>{WORKSPACES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          {workspace === "local" && universe === "demo" && <option value="local:demo">Imported demo data</option>}
        </select></label>}
        <Link className="icon-button settings-button" href={href("settings")} aria-label="Settings" title="Settings" aria-current={view === "settings" ? "page" : undefined}><Settings size={20} aria-hidden="true" /></Link>
      </div>
    </div></header>
    {view !== "news" && universe === "demo" && <div className="demo-ribbon" role="note"><p><span className="demo-badge">{demo ? "Demo mode" : "Demo companies"}</span><span>{demo ? "Articles, prices and model responses in this workspace are synthetic." : "Using local data for the demo company universe."}</span><Link href={href("settings", { tab: "glossary", term: "Synthetic demo" })}>About this data</Link></p></div>}
    {view !== "news" && error && <div className="api-alert" role="alert"><p><strong>{unreachable ? "Can't reach the research engine." : "Could not complete the request."}</strong> {unreachable ? "The local Python service on port 8000 isn't responding. Start the dev stack with npm.cmd run dev, then retry." : error}</p><button type="button" className="button secondary" onClick={reload} disabled={busy}>Retry</button></div>}
    <main id="main-content" className="content" tabIndex={-1}>
      {view === "news" && <GlobalNews api={api} href={href} />}
      {view !== "news" && !data && !error && <div className="loading-state"><LoaderCircle className="spin" size={24} aria-hidden="true" /><p>Opening your research workspace…</p></div>}
      {data && props && <>
        {view === "invest" && <InvestmentWorkspace api={api} data={data} href={href}
          onDemo={loadDemo} demoBusy={busy} />}
        {view === "analyse" && <EventsPanel {...props} />}
        {view === "results" && <div className="view-stack">
          <PageTitle title="Evidence" description="Inspect saved decisions, source records and model comparisons." />
          {subTabs("results", "Evidence sections")}
          {tab === "compare" ? <ComparisonsPanel {...props} /> : <SavedPanel {...props} />}
        </div>}
        {view === "settings" && <div className="view-stack">
          <PageTitle title="Settings" description="Manage research data, connections and appearance." />
          <div className="settings-layout">
            <aside className="settings-nav">{subTabs("settings", "Settings sections", true)}</aside>
            <div className="settings-body">
              {tab === "import" && <ImportsPanel {...props} />}
              {tab === "connections" && <ConnectionsPanel {...props} />}
              {tab === "glossary" && <section className="card" aria-labelledby="glossary-title"><h2 id="glossary-title">Glossary</h2><p className="muted section-note">Every number and label in plain English. Underlined terms on other pages show the same text on hover or focus.</p><GlossaryList key={term} initial={term} /></section>}
              {tab === "appearance" && <section className="card" aria-labelledby="appearance-title"><h2 id="appearance-title">Appearance</h2><p className="muted section-note">Light is the default. Your choice is saved in this browser.</p><AppearancePicker /></section>}
            </div>
          </div>
        </div>}
      </>}
    </main>
    <Toast message={notice} onDismiss={dismiss} />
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
