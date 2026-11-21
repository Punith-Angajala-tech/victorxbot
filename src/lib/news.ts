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

/** Macro channel a rule speaks to; used to group evidence in the macro engine. */
export type MacroFactor = "gold" | "usd" | "yields" | "inflation" | "fed" | "growth" | "geopolitics" | "risk";

export interface GoldRule {
  label: string;
  re: RegExp;
  /** Positive = typically supportive of gold, negative = typically a headwind. Magnitudes are judgement, documented here. */
  weight: number;
  factor: MacroFactor;
  /** Why the cue usually matters for gold — shown in explanations, phrased as a tendency, not a law. */
  why: string;
}

/** Topics that make a headline relevant to gold at all. */
export const RELEVANT =
  /\b(gold|bullion|xau|precious metal|fed|fomc|powell|warsh|central bank|ecb|rate (cut|hike|decision)s?|interest rates?|inflation|cpi|pce|payrolls?|jobs report|unemployment|treasur(y|ies)|yields?|dollar|greenback|usd|recession|gdp|tariffs?|war|military|missiles?|strikes?|sanctions?|ceasefire|iran|israel|russia|ukraine|hormuz|houthis?|geopolitic\w*|shutdown|safe[- ]haven|risk[- ]off|sell-?off|stocks|nasdaq|s&p|dow)\b/i;

/**
 * `subject … verb` within `span` characters, without crossing another market subject — so
 * "gold rallies as dollar slides" reads as gold up / dollar down, not gold down.
 */
const OTHER_SUBJECTS = "gold|bullion|dollar|greenback|usd|yields?|stocks|equities|treasur\\w+|bonds?|oil|silver|bitcoin|euro|yen";
function near(subject: string, verbs: string, span: number): RegExp {
  return new RegExp(`\\b(${subject})\\b(?:(?!\\b(?:${OTHER_SUBJECTS})\\b).){0,${span}}?\\b(${verbs})\\b`, "i");
}

/** Directional rules for gold. Positive = supportive of gold (risk-off, weaker USD, lower real yields). */
export const GOLD_RULES: GoldRule[] = [
  { label: "gold up", re: near("gold", "rises?|rose|gains?|jumps?|rall(y|ies)|climbs?|surges?|record|soars?|higher", 40), weight: 0.6, factor: "gold", why: "reported gold strength" },
  { label: "gold down", re: near("gold", "falls?|fell|drops?|slides?|slips?|plunges?|slumps?|tumbles?|lower|retreats?", 40), weight: -0.6, factor: "gold", why: "reported gold weakness" },
  { label: "safe-haven demand", re: /\b(safe[- ]haven|risk[- ]off|flight to safety)\b/i, weight: 0.4, factor: "risk", why: "safe-haven demand tends to favour gold" },
  { label: "conflict", re: /\b(war|missiles?|(air ?)?strikes?|attacks?|invasion|military|hit (a )?mine|projectile|escalat\w+)\b/i, weight: 0.35, factor: "geopolitics", why: "conflict risk often lifts safe-haven demand" },
  { label: "sanctions/tension", re: /\b(sanctions?|tensions?|standoff|threat(en)?s?)\b/i, weight: 0.2, factor: "geopolitics", why: "political tension can add a risk premium" },
  { label: "de-escalation", re: /\b(ceasefire|peace (deal|talks)|truce|de-?escalat\w+|easing tensions)\b/i, weight: -0.35, factor: "geopolitics", why: "easing tension can reduce safe-haven demand" },
  { label: "dovish Fed", re: /\b(rate cuts?|cut(s|ting)? rates|dovish|easing cycle|pause hikes)\b/i, weight: 0.4, factor: "fed", why: "lower expected rates reduce the cost of holding gold" },
  { label: "hawkish Fed", re: /\b(rate hikes?|hik(e|es|ing) rates|hawkish|tighten(ing)?)\b/i, weight: -0.4, factor: "fed", why: "higher expected rates raise the cost of holding gold" },
  { label: "weaker dollar", re: near("dollar|greenback|usd", "falls?|fell|weak\\w*|slides?|drops?|slumps?|lower", 30), weight: 0.35, factor: "usd", why: "a weaker dollar makes gold cheaper for non-USD buyers" },
  { label: "stronger dollar", re: near("dollar|greenback|usd", "rises?|rose|strong\\w*|gains?|jumps?|rall(y|ies)|higher|surges?", 30), weight: -0.35, factor: "usd", why: "a stronger dollar tends to weigh on dollar-priced gold" },
  { label: "yields down", re: near("yields?", "falls?|fell|drops?|slides?|lower|declines?", 30), weight: 0.3, factor: "yields", why: "falling yields lower the opportunity cost of gold" },
  { label: "yields up", re: near("yields?", "rises?|rose|jumps?|climbs?|higher|surges?|spikes?", 30), weight: -0.3, factor: "yields", why: "rising yields raise the opportunity cost of gold" },
  { label: "equity sell-off", re: /\b(stocks|nasdaq|s&p( 500)?|dow|equities|markets?)\b.{0,40}\b(plunges?|tumbles?|sell-?off|hammered|rout|crash\w*|slumps?)\b|\b(sell-?off|rout)\b/i, weight: 0.25, factor: "risk", why: "equity stress can push money toward havens" },
  { label: "economic stress", re: /\b(recession|slowdown|shutdown|crisis|default|uncertainty)\b/i, weight: 0.25, factor: "growth", why: "economic stress can raise haven demand and rate-cut odds" },
  { label: "hot inflation", re: /\binflation\b.{0,30}\b(rises?|hotter|accelerat\w+|jumps?|surges?|higher)\b/i, weight: -0.15, factor: "inflation", why: "hot inflation can mean higher-for-longer rates, though gold is also an inflation hedge" },
  { label: "strong jobs", re: /\b(jobs|payrolls|hiring)\b.{0,30}\b(beat|strong\w*|surges?|jumps?)\b/i, weight: -0.25, factor: "growth", why: "strong jobs data can lift rate expectations" },
];

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/** Relevance + directional keyword score for one headline. */
export function scoreGoldHeadline(text: string): { relevant: boolean; score: number; drivers: string[] } {
  const relevant = RELEVANT.test(text);
  if (!relevant) return { relevant, score: 0, drivers: [] };
  const hits = GOLD_RULES.filter((r) => r.re.test(text));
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
