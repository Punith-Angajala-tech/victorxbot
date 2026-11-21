import { atr, lastValue, rsi } from "../analysis/indicators";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import { detectSignificantSwings } from "./MarketStructureEngine";
import type { Side } from "./types";

export interface Divergence {
  type: Side;
  timeframe: "5m";
  priceFrom: number;
  priceTo: number;
  rsiFrom: number;
  rsiTo: number;
  time: number;
}

export interface MomentumAnalysis {
  available: boolean;
  reason: string | null;
  rsi7: number | null;
  rsi7Slope: number | null;
  rsi14m5: number | null;
  rsi14m5Slope: number | null;
  /** close − close[n] on 1m. */
  roc: number | null;
  /** roc / ATR14(1m): movement in volatility units. */
  volAdjustedMove: number | null;
  /** roc now − roc n bars earlier. */
  acceleration: number | null;
  divergence: Divergence | null;
}

/** Regular RSI divergence between the last two significant 5m swing highs (or lows). */
export function detectDivergence(q5: TimeframeQuality, cfg: EngineConfig): Divergence | null {
  const candles = q5.candles.slice(-cfg.patternBars);
  const a = lastValue(atr(candles, 14));
  if (!a) return null;
  const r = rsi(candles.map((c) => c.close), 14);
  const { lookback, minAtr } = cfg.swing["5m"];
  const swings = detectSignificantSwings(candles, lookback, minAtr * a);
  for (const type of ["high", "low"] as const) {
    const list = swings.filter((s) => s.type === type).slice(-2);
    if (list.length < 2) continue;
    const [p, c] = list as [(typeof list)[0], (typeof list)[0]];
    const rp = r[p.index];
    const rc = r[c.index];
    if (rp == null || rc == null) continue;
    if (c.index < candles.length - 30) continue;
    if (type === "high" && c.price > p.price && rc < rp) return { type: "bearish", timeframe: "5m", priceFrom: p.price, priceTo: c.price, rsiFrom: rp, rsiTo: rc, time: c.time };
    if (type === "low" && c.price < p.price && rc > rp) return { type: "bullish", timeframe: "5m", priceFrom: p.price, priceTo: c.price, rsiFrom: rp, rsiTo: rc, time: c.time };
  }
  return null;
}

export function analyzeMomentum(q1: TimeframeQuality, q5: TimeframeQuality, cfg: EngineConfig): MomentumAnalysis {
  const base: MomentumAnalysis = { available: false, reason: null, rsi7: null, rsi7Slope: null, rsi14m5: null, rsi14m5Slope: null, roc: null, volAdjustedMove: null, acceleration: null, divergence: null };
  if (!q1.sufficient) return { ...base, reason: `${q1.candles.length}/${q1.minBars} completed 1m bars` };
  const n = cfg.momentum.rocBars;
  const s = cfg.momentum.rsiSlopeBars;
  const closes = q1.candles.map((c) => c.close);
  const r7 = rsi(closes, 7);
  const last = closes.length - 1;
  const rsi7 = r7[last] ?? null;
  const rsi7Prev = r7[last - s] ?? null;
  const a1 = lastValue(atr(q1.candles, 14));
  const roc = closes[last]! - closes[last - n]!;
  const rocPrev = last - 2 * n >= 0 ? closes[last - n]! - closes[last - 2 * n]! : null;
  let rsi14m5: number | null = null;
  let rsi14m5Slope: number | null = null;
  if (q5.sufficient) {
    const r14 = rsi(q5.candles.map((c) => c.close), 14);
    const l5 = r14.length - 1;
    rsi14m5 = r14[l5] ?? null;
    const prev = r14[l5 - s] ?? null;
    rsi14m5Slope = rsi14m5 !== null && prev !== null ? rsi14m5 - prev : null;
  }
  return {
    available: true,
    reason: null,
    rsi7,
    rsi7Slope: rsi7 !== null && rsi7Prev !== null ? rsi7 - rsi7Prev : null,
    rsi14m5,
    rsi14m5Slope,
    roc,
    volAdjustedMove: a1 ? roc / a1 : null,
    acceleration: rocPrev === null ? null : roc - rocPrev,
    divergence: q5.sufficient ? detectDivergence(q5, cfg) : null,
  };
}
