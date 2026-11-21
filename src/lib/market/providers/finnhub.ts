/** Raw headline as returned by Finnhub `/news`, normalized to UTC ms. */
export interface RawHeadline {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  category: string;
  publishedAt: number;
}

export const FINNHUB_NEWS_CATEGORIES = ["general", "forex"] as const;

/** Parse Finnhub `/news` rows; rows without id, headline or a valid unix-seconds datetime are dropped. */
export function parseFinnhubNews(raw: unknown): RawHeadline[] {
  if (!Array.isArray(raw)) return [];
  const out: RawHeadline[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const dt = Number(o["datetime"]);
    const headline = typeof o["headline"] === "string" ? o["headline"].trim() : "";
    if (o["id"] == null || !headline || !Number.isFinite(dt) || dt <= 0) continue;
    out.push({
      id: String(o["id"]),
      headline,
      summary: typeof o["summary"] === "string" ? o["summary"] : "",
      source: typeof o["source"] === "string" ? o["source"] : "Unknown",
      url: typeof o["url"] === "string" && o["url"].startsWith("http") ? o["url"] : null,
      category: typeof o["category"] === "string" ? o["category"] : "",
      publishedAt: dt * 1000,
    });
  }
  return out;
}

/** Merge category feeds, drop repeated ids/headlines, newest first. */
export function mergeHeadlines(lists: RawHeadline[][]): RawHeadline[] {
  const seen = new Set<string>();
  const out: RawHeadline[] = [];
  for (const h of lists.flat()) {
    const k = h.headline.toLowerCase();
    if (seen.has(h.id) || seen.has(k)) continue;
    seen.add(h.id);
    seen.add(k);
    out.push(h);
  }
  return out.sort((a, b) => b.publishedAt - a.publishedAt);
}
