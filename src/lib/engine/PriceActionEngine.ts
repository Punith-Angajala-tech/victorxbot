import { atr, lastValue } from "../analysis/indicators";
import type { Candle } from "../market/types";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import type { Side, Timeframe } from "./types";

export interface Fvg {
  type: Side;
  top: number;
  bottom: number;
  size: number;
  /** Open time of the third (confirming) bar, UTC seconds. */
  time: number;
  index: number;
  timeframe: Timeframe;
  mitigation: "unmitigated" | "partial" | "mitigated";
}

export interface Displacement {
  direction: Side;
  bodyAtr: number;
  bodyRatio: number;
  relativeRange: number;
  time: number;
  index: number;
}

export interface CandlePattern {
  kind: "bullish-engulfing" | "bearish-engulfing" | "bullish-pin" | "bearish-pin";
  direction: Side;
  time: number;
  index: number;
  detail: string;
}

export interface CandleAnatomy {
  upperWickRatio: number;
  lowerWickRatio: number;
  bodyRatio: number;
  /** (close − low) / (high − low): 1 = closed at the high. */
  closeLocation: number;
}

export interface PriceActionAnalysis {
  available: boolean;
  reason: string | null;
  timeframe: Timeframe;
  atr: number | null;
  fvgs: Fvg[];
  latestOpenFvg: Fvg | null;
  displacement: Displacement | null;
  patterns: CandlePattern[];
  lastCandle: CandleAnatomy | null;
}

export function anatomy(c: Candle): CandleAnatomy | null {
  const range = c.high - c.low;
  if (range <= 0) return null;
  return {
    upperWickRatio: (c.high - Math.max(c.open, c.close)) / range,
    lowerWickRatio: (Math.min(c.open, c.close) - c.low) / range,
    bodyRatio: Math.abs(c.close - c.open) / range,
    closeLocation: (c.close - c.low) / range,
  };
}

/**
 * Three-candle fair value gaps: bullish when bar[i−2].high < bar[i].low, bearish when
 * bar[i−2].low > bar[i].high. Gaps smaller than `minSize` are ignored. Mitigation is judged
 * only from bars after the gap formed.
 */
export function detectFairValueGaps(candles: Candle[], timeframe: Timeframe, minSize: number, fromIndex = 2): Fvg[] {
  const out: Fvg[] = [];
  for (let i = Math.max(2, fromIndex); i < candles.length; i++) {
    const a = candles[i - 2]!;
    const c = candles[i]!;
    let gap: Omit<Fvg, "mitigation"> | null = null;
    if (a.high < c.low && c.low - a.high >= minSize) gap = { type: "bullish", bottom: a.high, top: c.low, size: c.low - a.high, time: c.time, index: i, timeframe };
    else if (a.low > c.high && a.low - c.high >= minSize) gap = { type: "bearish", bottom: c.high, top: a.low, size: a.low - c.high, time: c.time, index: i, timeframe };
    if (!gap) continue;
    let mitigation: Fvg["mitigation"] = "unmitigated";
    for (let k = i + 1; k < candles.length; k++) {
      const n = candles[k]!;
      if (gap.type === "bullish") {
        if (n.low <= gap.bottom) {
          mitigation = "mitigated";
          break;
        }
        if (n.low < gap.top) mitigation = "partial";
      } else {
        if (n.high >= gap.top) {
          mitigation = "mitigated";
          break;
        }
        if (n.high > gap.bottom) mitigation = "partial";
      }
    }
    out.push({ ...gap, mitigation });
  }
  return out;
}

/** Displacement: body ≥ `bodyAtr`×ATR and body ≥ `bodyRatio` of range, within the last `lookback` bars. */
export function detectDisplacement(candles: Candle[], atr14: number, cfg: EngineConfig["priceAction"]): Displacement | null {
  const ranges = candles.slice(-21, -1).map((c) => c.high - c.low);
  const avgRange = ranges.length ? ranges.reduce((a, b) => a + b, 0) / ranges.length : null;
  for (let j = candles.length - 1; j >= Math.max(0, candles.length - cfg.displacementLookback); j--) {
    const c = candles[j]!;
    const range = c.high - c.low;
    const body = Math.abs(c.close - c.open);
    if (range <= 0 || atr14 <= 0) continue;
    if (body / atr14 >= cfg.displacementBodyAtr && body / range >= cfg.displacementBodyRatio) {
      return { direction: c.close > c.open ? "bullish" : "bearish", bodyAtr: body / atr14, bodyRatio: body / range, relativeRange: avgRange ? range / avgRange : 1, time: c.time, index: j };
    }
  }
  return null;
}

/** Engulfing and pin-bar candidates on the last two completed bars. */
export function detectPatterns(candles: Candle[], cfg: EngineConfig["priceAction"]): CandlePattern[] {
  const out: CandlePattern[] = [];
  for (let j = Math.max(1, candles.length - 2); j < candles.length; j++) {
    const c = candles[j]!;
    const p = candles[j - 1]!;
    const body = Math.abs(c.close - c.open);
    const range = c.high - c.low;
    if (range <= 0) continue;
    const pBull = p.close > p.open;
    const pBear = p.close < p.open;
    if (c.close > c.open && pBear && c.close >= p.open && c.open <= p.close && body > Math.abs(p.close - p.open))
      out.push({ kind: "bullish-engulfing", direction: "bullish", time: c.time, index: j, detail: "Bullish body engulfs prior bearish body" });
    if (c.close < c.open && pBull && c.close <= p.open && c.open >= p.close && body > Math.abs(p.close - p.open))
      out.push({ kind: "bearish-engulfing", direction: "bearish", time: c.time, index: j, detail: "Bearish body engulfs prior bullish body" });
    const a = anatomy(c)!;
    const lower = a.lowerWickRatio * range;
    const upper = a.upperWickRatio * range;
    if (lower >= cfg.pinWickBodyRatio * body && a.lowerWickRatio >= cfg.pinWickRangeRatio && a.closeLocation >= 2 / 3)
      out.push({ kind: "bullish-pin", direction: "bullish", time: c.time, index: j, detail: `Lower wick ${(a.lowerWickRatio * 100).toFixed(0)}% of range, close in upper third` });
    if (upper >= cfg.pinWickBodyRatio * body && a.upperWickRatio >= cfg.pinWickRangeRatio && a.closeLocation <= 1 / 3)
      out.push({ kind: "bearish-pin", direction: "bearish", time: c.time, index: j, detail: `Upper wick ${(a.upperWickRatio * 100).toFixed(0)}% of range, close in lower third` });
  }
  return out;
}

export function analyzePriceAction(q: TimeframeQuality, cfg: EngineConfig): PriceActionAnalysis {
  const base: PriceActionAnalysis = { available: false, reason: null, timeframe: q.timeframe, atr: null, fvgs: [], latestOpenFvg: null, displacement: null, patterns: [], lastCandle: null };
  if (!q.sufficient) return { ...base, reason: `${q.candles.length}/${q.minBars} completed ${q.timeframe} bars` };
  const candles = q.candles.slice(-cfg.patternBars);
  const atr14 = lastValue(atr(candles, 14));
  if (atr14 === null || atr14 <= 0) return { ...base, reason: "ATR unavailable" };
  const pa = cfg.priceAction;
  const fvgs = detectFairValueGaps(candles, q.timeframe, pa.minFvgAtr * atr14, candles.length - pa.fvgLookbackBars);
  const open = fvgs.filter((g) => g.mitigation !== "mitigated");
  return {
    ...base,
    available: true,
    atr: atr14,
    fvgs,
    latestOpenFvg: open.at(-1) ?? null,
    displacement: detectDisplacement(candles, atr14, pa),
    patterns: detectPatterns(candles, pa),
    lastCandle: anatomy(candles.at(-1)!),
  };
}
