import type { UsdIndexRow } from "../market/providers/ecb";
import type { YieldRow } from "../market/providers/treasury";
import type { MacroFactor } from "../news";
import type { CalendarEventView } from "./EconomicCalendarService";
import type { AnalyzedNews } from "./FinancialNewsService";
import type { Freshness } from "./types";

/**
 * XAUUSD macro interpretation. Each factor reports what the data shows and the usual gold
 * implication as a tendency. Market factors come from official daily data; news factors from
 * classified headlines. Nothing here produces a trade signal.
 */

export type Tilt = -1 | 0 | 1;
export type FactorKind = "market" | "news" | "calendar";

export interface MacroFactorReading {
  id: "usd" | "yields" | "inflation" | "rates" | "fed" | "geopolitics" | "risk" | "events";
  name: string;
  kind: FactorKind;
  /** What the data shows, in plain words. */
  reading: string;
  /** Few-word summary used in the environment line. */
  short: string;
  /** +1 typically supportive for gold, −1 typically a headwind, 0 neutral/ambiguous, null no data. */
  tilt: Tilt | null;
  implication: string;
  evidence: string[];
  source: string;
  asOf: number | null;
}

export type MacroLean = "supportive" | "headwind" | "mixed" | "neutral" | "insufficient";

export const LEAN_LABEL: Record<MacroLean, string> = {
  supportive: "Leaning supportive for gold",
  headwind: "Leaning headwind for gold",
  mixed: "Mixed — factors conflict",
  neutral: "Broadly neutral",
  insufficient: "Insufficient evidence",
};

export interface SourceReliability {
  name: string;
  tier: string;
  asOf: number | null;
  freshness: Freshness;
}

export interface MacroIntelligence {
  lean: MacroLean;
  environment: string;
  factors: MacroFactorReading[];
  developments: AnalyzedNews[];
  supporting: MacroFactorReading[];
  conflicting: MacroFactorReading[];
  upcoming: CalendarEventView[];
  sources: SourceReliability[];
}

/** Configurable thresholds for the market factors (changes measured over `lookback` sessions). */
export const MACRO_RULES = {
  lookback: 5,
  usdPct: 0.005,
  yieldBp: 10,
  breakevenBp: 5,
  newsMinItems: 2,
  newsMinNet: 0.4,
  newsWeight: 0.5,
  minFactorsWithData: 3,
  leanThreshold: 1,
};

function change<T>(rows: T[], pick: (r: T) => number | null, lookback: number): { from: number; to: number; sessions: number; asOf: T } | null {
  const valid = rows.filter((r) => pick(r) !== null);
  if (valid.length < 2) return null;
  const last = valid[valid.length - 1]!;
  const first = valid[Math.max(0, valid.length - 1 - lookback)]!;
  return { from: pick(first)!, to: pick(last)!, sessions: valid.length - 1 - Math.max(0, valid.length - 1 - lookback), asOf: last };
}

const bp = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))} bp`;

function usdFactor(usd: UsdIndexRow[] | null): MacroFactorReading {
  const base = { id: "usd" as const, name: "US dollar", kind: "market" as const, source: "ECB reference rates, DXY weights" };
  const c = usd ? change(usd, (r) => r.value, MACRO_RULES.lookback) : null;
  if (!c) return { ...base, reading: "No dollar data", short: "", tilt: null, implication: "Cannot assess the dollar channel.", evidence: [], asOf: null };
  const pct = c.to / c.from - 1;
  const tilt: Tilt = pct > MACRO_RULES.usdPct ? -1 : pct < -MACRO_RULES.usdPct ? 1 : 0;
  const word = tilt === -1 ? "firmer" : tilt === 1 ? "softer" : "broadly flat";
  return {
    ...base,
    short: `dollar ${word}`,
    reading: `Dollar ${word}: index ${c.to.toFixed(2)} (${pct >= 0 ? "+" : "−"}${Math.abs(pct * 100).toFixed(2)}% over ${c.sessions} sessions)`,
    tilt,
    implication:
      tilt === -1
        ? "A firmer dollar has tended to weigh on gold, though both can rise together during risk-off stress."
        : tilt === 1
          ? "A softer dollar has tended to support gold by making it cheaper outside the US."
          : "No clear dollar move to lean on.",
    evidence: [`ECB-fix dollar index ${c.from.toFixed(2)} → ${c.to.toFixed(2)}`],
    asOf: c.asOf.date,
  };
}

function yieldFactors(rows: YieldRow[] | null): MacroFactorReading[] {
  const src = "US Treasury daily yield curves";
  const real = rows ? change(rows, (r) => r.real10, MACRO_RULES.lookback) : null;
  const nom10 = rows ? change(rows, (r) => r.y10, MACRO_RULES.lookback) : null;
  const two = rows ? change(rows, (r) => r.y2, MACRO_RULES.lookback) : null;
  const be = rows ? change(rows, (r) => (r.y10 !== null && r.real10 !== null ? r.y10 - r.real10 : null), MACRO_RULES.lookback) : null;
  const t = MACRO_RULES.yieldBp / 100;

  const lead = real ?? nom10;
  const yields: MacroFactorReading = lead
    ? (() => {
        const d = lead.to - lead.from;
        const tilt: Tilt = d > t ? -1 : d < -t ? 1 : 0;
        const label = real ? "10Y real yield" : "10Y yield";
        return {
          id: "yields",
          name: "Treasury yields",
          kind: "market",
          short: `${label} ${tilt === -1 ? "rising" : tilt === 1 ? "falling" : "steady"}`,
          reading: `${label} ${lead.to.toFixed(2)}% (${bp(d)} over ${lead.sessions} sessions)${nom10 && real ? `; nominal 10Y ${nom10.to.toFixed(2)}%` : ""}`,
          tilt,
          implication:
            tilt === -1
              ? "Rising real yields raise the opportunity cost of holding non-yielding gold — historically one of its main headwinds."
              : tilt === 1
                ? "Falling real yields lower the cost of holding gold and have tended to support it."
                : "Yields have not moved enough to matter on their own.",
          evidence: [`${label} ${lead.from.toFixed(2)}% → ${lead.to.toFixed(2)}%`],
          source: src,
          asOf: lead.asOf.date,
        };
      })()
    : { id: "yields", name: "Treasury yields", kind: "market", reading: "No yield data", short: "", tilt: null, implication: "Cannot assess the yield channel.", evidence: [], source: src, asOf: null };

  const inflation: MacroFactorReading = be && real
    ? (() => {
        const d = be.to - be.from;
        const dr = real.to - real.from;
        const b = MACRO_RULES.breakevenBp / 100;
        // Rising breakevens only help gold if real yields are not rising alongside (that would signal a hawkish response).
        const tilt: Tilt = d > b && dr <= b ? 1 : d < -b && dr >= -b ? -1 : 0;
        return {
          id: "inflation",
          name: "Inflation expectations",
          kind: "market",
          short: `breakevens ${d > b ? "rising" : d < -b ? "falling" : "steady"}`,
          reading: `10Y breakeven ${be.to.toFixed(2)}% (${bp(d)}), real yield ${bp(dr)}`,
          tilt,
          implication:
            tilt === 1
              ? "Inflation expectations are rising without a matching rise in real yields — the mix in which gold's hedge role tends to matter."
              : tilt === -1
                ? "Inflation expectations are easing while real yields hold up, which reduces the hedge appeal."
                : "Breakevens and real yields are not giving a clean read; higher inflation alone is not reliably bullish for gold.",
          evidence: [`Breakeven = nominal 10Y − TIPS 10Y: ${be.from.toFixed(2)}% → ${be.to.toFixed(2)}%`],
          source: src,
          asOf: be.asOf.date,
        };
      })()
    : { id: "inflation", name: "Inflation expectations", kind: "market", reading: "No breakeven data", short: "", tilt: null, implication: "Cannot assess inflation expectations.", evidence: [], source: src, asOf: null };

  const rates: MacroFactorReading = two
    ? (() => {
        const d = two.to - two.from;
        const tilt: Tilt = d > t ? -1 : d < -t ? 1 : 0;
        return {
          id: "rates",
          name: "Rate expectations",
          kind: "market",
          short: `2Y yield ${tilt === -1 ? "rising" : tilt === 1 ? "falling" : "steady"}`,
          reading: `2Y yield ${two.to.toFixed(2)}% (${bp(d)} over ${two.sessions} sessions)`,
          tilt,
          implication:
            tilt === -1
              ? "The 2-year yield is rising — the market is pricing a firmer Fed path, typically a gold headwind."
              : tilt === 1
                ? "The 2-year yield is falling — the market is pricing more easing, typically supportive for gold."
                : "Short-dated yields are steady; rate expectations are not shifting much.",
          evidence: [`2Y ${two.from.toFixed(2)}% → ${two.to.toFixed(2)}%`],
          source: src,
          asOf: two.asOf.date,
        };
      })()
    : { id: "rates", name: "Rate expectations", kind: "market", reading: "No 2Y yield data", short: "", tilt: null, implication: "Cannot assess rate expectations.", evidence: [], source: src, asOf: null };

  return [yields, inflation, rates];
}

function newsFactor(id: "fed" | "geopolitics" | "risk", name: string, factors: MacroFactor[], news: AnalyzedNews[] | null, words: [string, string]): MacroFactorReading {
  const base = { id, name, kind: "news" as const, source: "Finnhub headlines (keyword-classified)" };
  if (!news) return { ...base, reading: "News unavailable", short: "", tilt: null, implication: "Cannot assess from headlines.", evidence: [], asOf: null };
  const hits = news.flatMap((n) => n.reading.cues.filter((c) => factors.includes(c.rule.factor)).map((c) => ({ n, c })));
  const items = new Set(hits.map((h) => h.n.id));
  if (items.size === 0) return { ...base, reading: "No related headlines in the last 24 h", short: "", tilt: null, implication: "No headline evidence either way.", evidence: [], asOf: null };
  const net = hits.reduce((s, h) => s + h.c.weight, 0);
  const tilt: Tilt = items.size >= MACRO_RULES.newsMinItems && Math.abs(net) >= MACRO_RULES.newsMinNet ? (net > 0 ? 1 : -1) : 0;
  const lean = tilt === 1 ? words[0] : tilt === -1 ? words[1] : "no clear lean";
  const labels = [...new Set(hits.map((h) => h.c.rule.label))];
  return {
    ...base,
    short: `${name.replace(" (headlines)", "")} headlines ${lean}`,
    reading: `${items.size} headline${items.size === 1 ? "" : "s"}, ${lean} (${labels.join(", ")})`,
    tilt,
    implication:
      tilt === 0 ? "Headlines do not point clearly one way." : `Headline tone is ${lean}; ${hits.find((h) => Math.sign(h.c.weight) === tilt)?.c.rule.why ?? ""}.`,
    evidence: [...items].slice(0, 3).map((id) => news.find((n) => n.id === id)!.headline),
    asOf: Math.max(...hits.map((h) => h.n.publishedAt)),
  };
}

function eventsFactor(upcoming: CalendarEventView[] | null): MacroFactorReading {
  const base = { id: "events" as const, name: "Major announcements", kind: "calendar" as const, source: "Forex Factory weekly calendar" };
  if (!upcoming) return { ...base, reading: "Calendar unavailable", short: "", tilt: null, implication: "Scheduled event risk is unknown.", evidence: [], asOf: null };
  if (upcoming.length === 0) return { ...base, reading: "No high-impact USD releases left in the published week", short: "", tilt: 0, implication: "No scheduled catalyst visible; next week's schedule may not be published yet.", evidence: [], asOf: null };
  return {
    ...base,
    short: `${upcoming.length} high-impact USD release${upcoming.length === 1 ? "" : "s"} ahead`,
    reading: `${upcoming.length} high-impact USD release${upcoming.length === 1 ? "" : "s"} ahead`,
    tilt: 0,
    implication: "Scheduled releases add volatility risk; the direction depends on the outcome, so they carry no lean here.",
    evidence: upcoming.map((e) => e.name),
    asOf: upcoming[0]!.time,
  };
}

export interface MacroInputs {
  nowMs: number;
  news: AnalyzedNews[] | null;
  yields: YieldRow[] | null;
  usd: UsdIndexRow[] | null;
  events: CalendarEventView[] | null;
  sources: SourceReliability[];
}

export function buildMacroIntelligence(input: MacroInputs): MacroIntelligence {
  const upcoming = input.events ? input.events.filter((e) => e.msTo > 0 && e.impact === "high" && e.currency === "USD").slice(0, 3) : null;
  const factors: MacroFactorReading[] = [
    usdFactor(input.usd),
    ...yieldFactors(input.yields),
    newsFactor("fed", "Fed policy (headlines)", ["fed"], input.news, ["dovish-leaning", "hawkish-leaning"]),
    newsFactor("geopolitics", "Geopolitics", ["geopolitics"], input.news, ["tension rising", "tension easing"]),
    newsFactor("risk", "Risk sentiment", ["risk", "growth"], input.news, ["risk-off", "risk-on"]),
    eventsFactor(upcoming),
  ];
  const directional = factors.filter((f) => f.kind !== "calendar" && f.tilt !== null);
  const score = directional.reduce((s, f) => s + f.tilt! * (f.kind === "news" ? MACRO_RULES.newsWeight : 1), 0);
  const supportive = directional.filter((f) => f.tilt === 1);
  const headwinds = directional.filter((f) => f.tilt === -1);
  let lean: MacroLean;
  if (directional.length < MACRO_RULES.minFactorsWithData) lean = "insufficient";
  else if (score >= MACRO_RULES.leanThreshold) lean = "supportive";
  else if (score <= -MACRO_RULES.leanThreshold) lean = "headwind";
  else if (supportive.length && headwinds.length) lean = "mixed";
  else lean = "neutral";

  const developments = (input.news ?? [])
    .filter((n) => n.reading.sentiment !== "insufficient")
    .sort((a, b) => Math.abs(b.reading.bull - b.reading.bear) * recency(b, input.nowMs) - Math.abs(a.reading.bull - a.reading.bear) * recency(a, input.nowMs))
    .slice(0, 5);

  const environment =
    directional.length === 0
      ? "Not enough data to describe the macro backdrop."
      : capitalize(
          factors
            .filter((f) => f.short && (f.kind !== "news" || f.tilt !== 0))
            .map((f) => f.short)
            .join(", "),
        ) + ".";

  return {
    lean,
    environment,
    factors,
    developments,
    supporting: lean === "headwind" ? headwinds : supportive,
    conflicting: lean === "headwind" ? supportive : headwinds,
    upcoming: upcoming ?? [],
    sources: input.sources,
  };
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const recency = (n: AnalyzedNews, now: number) => Math.pow(0.5, Math.max(0, now - n.publishedAt) / (6 * 3_600_000));
