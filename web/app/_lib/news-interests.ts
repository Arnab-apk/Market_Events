/** Indian stocks and sector indices represented by the global news feed. */
export const STOCK_INTERESTS: readonly { id: string; label: string; symbols: readonly string[]; topics: readonly string[] }[] = [
  { id: "energy", label: "Energy", symbols: ["RELIANCE", "BPCL", "ONGC", "NIFTYENERGY"], topics: ["energy"] },
  { id: "banking", label: "Banks and finance", symbols: ["HDFCBANK", "ICICIBANK", "NIFTYBANK"], topics: [] },
  { id: "technology", label: "Technology", symbols: ["TCS", "INFY", "NIFTYIT"], topics: [] },
  { id: "aviation", label: "Aviation", symbols: ["INDIGO"], topics: [] },
  { id: "materials", label: "Paints and chemicals", symbols: ["ASIANPAINT", "BERGEPAINT", "PIDILITIND"], topics: [] },
  { id: "broad-market", label: "Broad market", symbols: ["NIFTY50", "SENSEX"], topics: ["equities"] },
];

/** Validate a parsed storage value and return unique IDs in display order. */
export function sanitizeNewsInterests(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return STOCK_INTERESTS.map(option => option.id).filter(id => value.includes(id));
}

type NewsItem = { topic: string; mentioned?: readonly string[] };

/** Direct mentions and topic watchlists are separate feed signals. Either can match an interest. */
export function matchesNewsInterests(
  story: NewsItem,
  interests: readonly string[],
  topicWatchlist: readonly string[] = [],
): boolean {
  if (!interests.length) return true;
  const symbols = new Set([...(story.mentioned ?? []), ...topicWatchlist].map(value =>
    value.trim().toUpperCase().replace(/^NSE:/, "")));
  return STOCK_INTERESTS.some(option => interests.includes(option.id) && (
    option.topics.includes(story.topic) || option.symbols.some(symbol => symbols.has(symbol))
  ));
}
