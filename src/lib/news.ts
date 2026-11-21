import type { RawHeadline } from "./market/providers/finnhub";
import type { Provenance } from "./market/types";

export interface NewsItem {
  id: string;
  headline: string;
  source: string;
  url: string | null;
  publishedAt: number;
  /** −1 (gold-negative) … +1 (gold-positive); keyword heuristic, not a language model. */
  sentiment: number;
  /** Rule labels that produced the score, shown so the number is explainable. */
  drivers: string[];
  provenance: Provenance;
}

interface Rule {
  label: string;
  re: RegExp;
  weight: number;
}

/** Topics that make a headline relevant to gold at all. */
const RELEVANT =
  /\b(gold|bullion|xau|precious metal|fed|fomc|powell|warsh|central bank|ecb|rate (cut|hike|decision)s?|interest rates?|inflation|cpi|pce|payrolls?|jobs report|unemployment|treasur(y|ies)|yields?|dollar|greenback|usd|recession|gdp|tariffs?|war|military|missiles?|strikes?|sanctions?|ceasefire|iran|israel|russia|ukraine|hormuz|houthis?|geopolitic\w*|shutdown|safe[- ]haven|risk[- ]off|sell-?off|stocks|nasdaq|s&p|dow)\b/i;

/** Directional rules for gold. Positive = supportive of gold (risk-off, weaker USD, lower real yields). */
const RULES: Rule[] = [
  { label: "gold up", re: /\bgold\b.{0,40}\b(rises?|rose|gains?|jumps?|rall(y|ies)|climbs?|surges?|record|soars?|higher)\b/i, weight: 0.6 },
  { label: "gold down", re: /\bgold\b.{0,40}\b(falls?|fell|drops?|slides?|slips?|plunges?|slumps?|tumbles?|lower|retreats?)\b/i, weight: -0.6 },
  { label: "safe-haven demand", re: /\b(safe[- ]haven|risk[- ]off|flight to safety)\b/i, weight: 0.4 },
  { label: "conflict", re: /\b(war|missiles?|(air ?)?strikes?|attacks?|invasion|military|hit (a )?mine|projectile|escalat\w+)\b/i, weight: 0.35 },
  { label: "sanctions/tension", re: /\b(sanctions?|tensions?|standoff|threat(en)?s?)\b/i, weight: 0.2 },
  { label: "de-escalation", re: /\b(ceasefire|peace (deal|talks)|truce|de-?escalat\w+|easing tensions)\b/i, weight: -0.35 },
  { label: "dovish Fed", re: /\b(rate cuts?|cut(s|ting)? rates|dovish|easing cycle|pause hikes)\b/i, weight: 0.4 },
  { label: "hawkish Fed", re: /\b(rate hikes?|hik(e|es|ing) rates|hawkish|tighten(ing)?)\b/i, weight: -0.4 },
  { label: "weaker dollar", re: /\b(dollar|greenback|usd)\b.{0,30}\b(falls?|fell|weak\w*|slides?|drops?|slumps?|lower)\b/i, weight: 0.35 },
  { label: "stronger dollar", re: /\b(dollar|greenback|usd)\b.{0,30}\b(rises?|rose|strong\w*|gains?|jumps?|rall(y|ies)|higher|surges?)\b/i, weight: -0.35 },
  { label: "yields down", re: /\byields?\b.{0,30}\b(falls?|fell|drops?|slides?|lower|declines?)\b/i, weight: 0.3 },
  { label: "yields up", re: /\byields?\b.{0,30}\b(rises?|rose|jumps?|climbs?|higher|surges?|spikes?)\b/i, weight: -0.3 },
  { label: "equity sell-off", re: /\b(stocks|nasdaq|s&p( 500)?|dow|equities|markets?)\b.{0,40}\b(plunges?|tumbles?|sell-?off|hammered|rout|crash\w*|slumps?)\b|\b(sell-?off|rout)\b/i, weight: 0.25 },
  { label: "economic stress", re: /\b(recession|slowdown|shutdown|crisis|default|uncertainty)\b/i, weight: 0.25 },
  { label: "hot inflation", re: /\binflation\b.{0,30}\b(rises?|hotter|accelerat\w+|jumps?|surges?|higher)\b/i, weight: -0.15 },
  { label: "strong jobs", re: /\b(jobs|payrolls|hiring)\b.{0,30}\b(beat|strong\w*|surges?|jumps?)\b/i, weight: -0.25 },
];

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/** Relevance + directional keyword score for one headline. */
export function scoreGoldHeadline(text: string): { relevant: boolean; score: number; drivers: string[] } {
  const relevant = RELEVANT.test(text);
  if (!relevant) return { relevant, score: 0, drivers: [] };
  const hits = RULES.filter((r) => r.re.test(text));
  return { relevant, score: clamp(hits.reduce((s, r) => s + r.weight, 0)), drivers: hits.map((r) => r.label) };
}

/** Gold-relevant headlines within `maxAgeMs`, newest first. Irrelevant items are dropped, never scored. */
export function buildNewsFeed(raw: RawHeadline[], nowMs: number, opts: { maxAgeMs?: number; limit?: number } = {}): NewsItem[] {
  const maxAge = opts.maxAgeMs ?? 24 * 3_600_000;
  const out: NewsItem[] = [];
  for (const h of [...raw].sort((a, b) => b.publishedAt - a.publishedAt)) {
    if (nowMs - h.publishedAt > maxAge) continue;
    const s = scoreGoldHeadline(h.headline);
    if (!s.relevant) continue;
    out.push({ id: h.id, headline: h.headline, source: h.source, url: h.url, publishedAt: h.publishedAt, sentiment: s.score, drivers: s.drivers, provenance: "live" });
    if (out.length >= (opts.limit ?? 12)) break;
  }
  return out;
}

/** Recency-weighted mean sentiment (one-hour half-life). Null when there is nothing to average. */
export function aggregateSentiment(items: Pick<NewsItem, "publishedAt" | "sentiment">[], nowMs: number): number | null {
  if (items.length === 0) return null;
  let w = 0;
  let s = 0;
  for (const it of items) {
    const weight = Math.pow(0.5, Math.max(0, nowMs - it.publishedAt) / 3_600_000);
    w += weight;
    s += weight * it.sentiment;
  }
  return w > 0 ? s / w : null;
}
