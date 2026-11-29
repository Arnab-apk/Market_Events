import { type Article, type Company, POLICY_ORDER, type Run, type Workspace, sourceTitle } from "../types";

export const POLICIES = POLICY_ORDER;

export const companyName = (data: Workspace, id: string | null | undefined) => data.companies.find(row => row.instrument_id === id)?.name ?? id ?? "Unknown company";

export const byNewest = (a: Run, b: Run) => Date.parse(b.created_at) - Date.parse(a.created_at);

/** "NSE:NIFTY_MATERIALS" → "Nifty Materials". Display only. */
export const indexName = (id?: string) => id ? (id.split(":").pop() ?? id).split("_").map(word => word.charAt(0) + word.slice(1).toLowerCase()).join(" ") : "its benchmark";

/** Story titles carry a spoiler in brackets ("… (mixed evidence)"); the verdict pill says that instead. */
export const storyHeadline = (article: Article) => article.story_title?.replace(/\s*\(.*\)$/, "") ?? sourceTitle(article.text).title;

/** The company a story is about: the saved extraction first, else the first company named in the text. */
export function companyOf(data: Workspace, article?: Article | null, run?: Run | null): Company | undefined {
  const id = run?.extraction?.company_id;
  if (id) return data.companies.find(row => row.instrument_id === id);
  if (!article) return undefined;
  const text = article.text.toLowerCase();
  return data.companies.find(row => [row.name, ...(row.aliases ?? [])].some(name => text.includes(name.toLowerCase())));
}
