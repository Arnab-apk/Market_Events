// URL routing for the single-page app: maps ?view= and ?tab= (new names and the old pre-redesign
// names) onto the main tabs and Settings. Pure functions, no React.

export const VIEWS = ["invest", "news", "analyse", "results", "settings"] as const;
export type View = (typeof VIEWS)[number];
export const LIVE_SCOPE = { workspace: "local", universe: "live" } as const;

export function researchHref(view: string, extra?: Record<string, string>): string {
  return `/?${new URLSearchParams({ ...extra, view, ...LIVE_SCOPE })}`;
}

export const TABS = {
  invest: [],
  news: [],
  analyse: [],
  results: ["saved", "compare"],
  settings: ["import", "connections", "glossary", "appearance"],
} as const satisfies Record<View, readonly string[]>;

export const DEFAULT_TAB = { results: "saved", settings: "import" } as const;

/** Older deep links to research records and settings keep their meaning. */
const LEGACY: Record<string, { view: View; tab: string }> = {
  events: { view: "analyse", tab: "" },
  saved: { view: "results", tab: "saved" },
  comparisons: { view: "results", tab: "compare" },
  imports: { view: "settings", tab: "import" },
  connections: { view: "settings", tab: "connections" },
};

const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const isView = (value: string): value is View => (VIEWS as readonly string[]).includes(value);

export function normalizeView(view: string | null | undefined, tab: string | null | undefined): { view: View; tab: string } {
  const requested = view || "";
  const wanted = tab || "";
  if (own(LEGACY, requested)) return { ...LEGACY[requested] };
  if (!isView(requested)) return { view: "invest", tab: "" };
  const tabs: readonly string[] = TABS[requested];
  if (!tabs.length) return { view: requested, tab: "" };
  return { view: requested, tab: tabs.includes(wanted) ? wanted : DEFAULT_TAB[requested as keyof typeof DEFAULT_TAB] };
}

/** A copy of the query with the live scope and view/tab normalized. */
export function normalizeQuery(parameters: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(parameters);
  const { view, tab } = normalizeView(parameters.get("view"), parameters.get("tab"));
  next.set("view", view);
  next.set("workspace", LIVE_SCOPE.workspace);
  next.set("universe", LIVE_SCOPE.universe);
  if (tab) next.set("tab", tab); else next.delete("tab");
  return next;
}
