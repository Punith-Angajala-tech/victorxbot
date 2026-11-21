import { atr, lastValue } from "../analysis/indicators";
import type { Candle } from "../market/types";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import { fx } from "./scoring";
import { TIMEFRAMES, type Side, type Timeframe } from "./types";

export type SwingLabel = "HH" | "HL" | "LH" | "LL" | null;

export interface SwingPoint {
  index: number;
  /** Bar open time, UTC seconds. */
  time: number;
  price: number;
  type: "high" | "low";
  label: SwingLabel;
  /** Index of the bar at which the swing became knowable (index + lookback) — no look-ahead. */
  confirmedIndex: number;
}

export interface StructureEvent {
  type: "BOS" | "CHoCH";
  direction: Side;
  /** Broken swing level. */
  price: number;
  /** Open time of the bar whose close broke the level, UTC seconds. */
  time: number;
  index: number;
  timeframe: Timeframe;
  method: string;
  validation: "confirmed";
}

export interface SRZone {
  type: "support" | "resistance";
  top: number;
  bottom: number;
  touches: number;
}

export type StructureTrend = "bullish" | "bearish" | "ranging" | "unknown";

export interface TimeframeStructure {
  timeframe: Timeframe;
  available: boolean;
  reason: string | null;
  swings: SwingPoint[];
  events: StructureEvent[];
  trend: StructureTrend;
  /** Trend implied by the last swing labels alone (HH+HL / LH+LL). */
  labelTrend: StructureTrend;
  lastEvent: StructureEvent | null;
  continuation: boolean;
  reversalCandidate: boolean;
  zones: SRZone[];
  nearestSupport: SRZone | null;
  nearestResistance: SRZone | null;
  atr: number | null;
  method: string;
}

/**
 * Fractal swings filtered for significance: a bar's high (low) must exceed `lookback` bars on
 * each side, consecutive same-type swings keep only the extreme, and a swing must move at least
 * `minAmplitude` from the previous opposite swing — so minor fluctuations are not structure.
 */
export function detectSignificantSwings(candles: Candle[], lookback: number, minAmplitude: number): SwingPoint[] {
  const raw: SwingPoint[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i]!;
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= lookback; k++) {
      const l = candles[i - k]!;
      const r = candles[i + k]!;
      if (!(c.high > l.high && c.high >= r.high)) isHigh = false;
      if (!(c.low < l.low && c.low <= r.low)) isLow = false;
    }
    if (isHigh) raw.push({ index: i, time: c.time, price: c.high, type: "high", label: null, confirmedIndex: i + lookback });
    if (isLow) raw.push({ index: i, time: c.time, price: c.low, type: "low", label: null, confirmedIndex: i + lookback });
  }
  const out: SwingPoint[] = [];
  for (const s of raw) {
    const last = out.at(-1);
    if (!last) {
      out.push(s);
      continue;
    }
    if (last.type === s.type) {
      if ((s.type === "high" && s.price > last.price) || (s.type === "low" && s.price < last.price)) out[out.length - 1] = s;
      continue;
    }
    if (Math.abs(s.price - last.price) < minAmplitude) continue;
    out.push(s);
  }
  let prevHigh: SwingPoint | null = null;
  let prevLow: SwingPoint | null = null;
  for (const s of out) {
    if (s.type === "high") {
      s.label = prevHigh ? (s.price > prevHigh.price ? "HH" : "LH") : null;
      prevHigh = s;
    } else {
      s.label = prevLow ? (s.price > prevLow.price ? "HL" : "LL") : null;
      prevLow = s;
    }
  }
  return out;
}

/**
 * Close-based structure breaks. A break of the latest confirmed, unbroken swing in the
 * direction of the prevailing structure is a BOS; against it, a CHoCH. Wick-only breaks do not count.
 */
export function detectStructureEvents(candles: Candle[], swings: SwingPoint[], timeframe: Timeframe, lookback: number): StructureEvent[] {
  const events: StructureEvent[] = [];
  const method = `Close beyond the latest confirmed fractal swing (lookback ${lookback})`;
  let trend: Side | null = null;
  let high: { s: SwingPoint; broken: boolean } | null = null;
  let low: { s: SwingPoint; broken: boolean } | null = null;
  let p = 0;
  const ordered = [...swings].sort((a, b) => a.confirmedIndex - b.confirmedIndex);
  for (let j = 0; j < candles.length; j++) {
    while (p < ordered.length && ordered[p]!.confirmedIndex <= j) {
      const s = ordered[p]!;
      if (s.type === "high") high = { s, broken: false };
      else low = { s, broken: false };
      p++;
    }
    const c = candles[j]!;
    if (high && !high.broken && j > high.s.index && c.close > high.s.price) {
      events.push({ type: trend === "bearish" ? "CHoCH" : "BOS", direction: "bullish", price: high.s.price, time: c.time, index: j, timeframe, method, validation: "confirmed" });
      high.broken = true;
      trend = "bullish";
    }
    if (low && !low.broken && j > low.s.index && c.close < low.s.price) {
      events.push({ type: trend === "bullish" ? "CHoCH" : "BOS", direction: "bearish", price: low.s.price, time: c.time, index: j, timeframe, method, validation: "confirmed" });
      low.broken = true;
      trend = "bearish";
    }
  }
  return events;
}

/** Cluster swing prices within `tolerance` into zones with at least two touches. */
export function supportResistanceZones(swings: SwingPoint[], price: number, tolerance: number): SRZone[] {
  const prices = swings.slice(-30).map((s) => s.price).sort((a, b) => a - b);
  const zones: SRZone[] = [];
  let group: number[] = [];
  const flush = () => {
    if (group.length >= 2) {
      const top = Math.max(...group);
      const bottom = Math.min(...group);
      const midZone = (top + bottom) / 2;
      zones.push({ type: midZone <= price ? "support" : "resistance", top, bottom, touches: group.length });
    }
    group = [];
  };
  for (const p of prices) {
    if (group.length && p - group[0]! > tolerance) flush();
    group.push(p);
  }
  flush();
  return zones;
}

function labelTrend(swings: SwingPoint[]): StructureTrend {
  const lastHigh = [...swings].reverse().find((s) => s.type === "high" && s.label);
  const lastLow = [...swings].reverse().find((s) => s.type === "low" && s.label);
  if (!lastHigh || !lastLow) return "unknown";
  if (lastHigh.label === "HH" && lastLow.label === "HL") return "bullish";
  if (lastHigh.label === "LH" && lastLow.label === "LL") return "bearish";
  return "ranging";
}

export function analyzeTimeframeStructure(q: TimeframeQuality, cfg: EngineConfig): TimeframeStructure {
  const { lookback, minAtr } = cfg.swing[q.timeframe];
  const method = `Fractal swings (±${lookback} bars, ≥${minAtr}×ATR14 amplitude), close-based BOS/CHoCH`;
  const empty: TimeframeStructure = {
    timeframe: q.timeframe,
    available: false,
    reason: null,
    swings: [],
    events: [],
    trend: "unknown",
    labelTrend: "unknown",
    lastEvent: null,
    continuation: false,
    reversalCandidate: false,
    zones: [],
    nearestSupport: null,
    nearestResistance: null,
    atr: null,
    method,
  };
  if (!q.sufficient) return { ...empty, reason: `${q.candles.length}/${q.minBars} completed bars` };
  const candles = q.candles.slice(-cfg.patternBars);
  const atr14 = lastValue(atr(candles, 14));
  if (atr14 === null || atr14 <= 0) return { ...empty, reason: "ATR unavailable" };
  const swings = detectSignificantSwings(candles, lookback, minAtr * atr14);
  const events = detectStructureEvents(candles, swings, q.timeframe, lookback);
  const lastEvent = events.at(-1) ?? null;
  const lt = labelTrend(swings);
  const trend: StructureTrend = lastEvent ? lastEvent.direction : lt;
  const price = candles.at(-1)!.close;
  const zones = supportResistanceZones(swings, price, 0.25 * atr14);
  const supports = zones.filter((z) => z.type === "support").sort((a, b) => b.top - a.top);
  const resistances = zones.filter((z) => z.type === "resistance").sort((a, b) => a.bottom - b.bottom);
  const recent = lastEvent !== null && lastEvent.index >= candles.length - 12;
  return {
    ...empty,
    available: true,
    swings,
    events,
    trend,
    labelTrend: lt,
    lastEvent,
    continuation: lastEvent?.type === "BOS",
    reversalCandidate: recent && lastEvent?.type === "CHoCH",
    zones,
    nearestSupport: supports[0] ?? null,
    nearestResistance: resistances[0] ?? null,
    atr: atr14,
  };
}

export type MultiTimeframeStructure = Record<Timeframe, TimeframeStructure>;

export function analyzeStructure(quality: Record<Timeframe, TimeframeQuality>, cfg: EngineConfig): MultiTimeframeStructure {
  const out = {} as MultiTimeframeStructure;
  for (const tf of TIMEFRAMES) out[tf] = analyzeTimeframeStructure(quality[tf], cfg);
  return out;
}

export const STRUCTURE_ROLE: Record<Timeframe, string> = {
  "4h": "Higher-level structure",
  "1h": "Intermediate structure",
  "15m": "Intraday direction",
  "5m": "Confirmation",
  "1m": "Entry context",
};

export function describeEvent(e: StructureEvent): string {
  return `${e.type} ${e.direction} through ${fx(e.price)} (${e.timeframe})`;
}
