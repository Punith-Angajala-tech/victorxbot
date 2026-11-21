import type { Candle } from "../market/types";
import type { FeatureSet, RegimeCode } from "./features";
import { mean, median, wilson } from "./math";
import { histogram, type Histogram } from "./stats";

/**
 * PatternDiscoveryService — configurable pattern definitions evaluated on causal features.
 * Outcomes use future bars for evaluation only; occurrence statistics are descriptive.
 */

export type PatternCategory = "trend-continuation" | "reversal" | "breakout" | "consolidation" | "volatility-expansion" | "momentum-exhaustion" | "liquidity" | "alignment";

export interface PatternDefinition {
  id: string;
  category: PatternCategory;
  name: string;
  formation: string;
  /** Returns the direction tested (+1 / −1) or 0 for non-directional patterns when the pattern forms; null when not formed. */
  detect: (f: (id: string) => number | null) => -1 | 0 | 1 | null;
}

const s = (x: number | null) => (x == null ? 0 : x > 0 ? 1 : x < 0 ? -1 : 0);

export const PATTERNS: PatternDefinition[] = [
  { id: "trend-continuation", category: "trend-continuation", name: "BOS in trend direction", formation: "Structural trend ±1 with a BOS in the same direction (≤10 bars) and EMA9/21 agreeing", detect: (f) => (f("struct_trend") && f("struct_trend") === f("bos_recent") && f("bos_recent") === f("ema_cross") ? (f("struct_trend")! > 0 ? 1 : -1) : null) },
  { id: "reversal-choch", category: "reversal", name: "Change of character", formation: "CHoCH within the last 10 bars", detect: (f) => (f("choch_recent") ? (f("choch_recent")! > 0 ? 1 : -1) : null) },
  { id: "breakout-expansion", category: "breakout", name: "Range-expansion breakout", formation: "Bar range ≥ 1.5×ATR closing beyond the last swing, from below-median volatility", detect: (f) => ((f("range_atr") ?? 0) >= 1.5 && (f("vol_pctile") ?? 1) < 0.5 ? ((f("swing_high_dist") ?? 0) > 0 ? 1 : (f("swing_low_dist") ?? 0) < 0 ? -1 : null) : null) },
  { id: "consolidation", category: "consolidation", name: "Consolidation", formation: "Volatility percentile ≤ 0.2 and ADX < 20", detect: (f) => ((f("vol_pctile") ?? 1) <= 0.2 && (f("adx") ?? 1) < 0.2 ? 0 : null) },
  { id: "vol-expansion", category: "volatility-expansion", name: "Volatility expansion", formation: "5-bar volatility ≥ 1.75× 20-bar volatility", detect: (f) => ((f("vol_expansion") ?? 0) >= 0.75 ? 0 : null) },
  { id: "momentum-exhaustion", category: "momentum-exhaustion", name: "Momentum exhaustion", formation: "RSI ≥ 75 with decelerating momentum (tested short) or RSI ≤ 25 with accelerating momentum (tested long)", detect: (f) => ((f("rsi_14") ?? 0.5) >= 0.75 && (f("mom_accel") ?? 0) < 0 ? -1 : (f("rsi_14") ?? 0.5) <= 0.25 && (f("mom_accel") ?? 0) > 0 ? 1 : null) },
  { id: "sweep-rejection", category: "liquidity", name: "Sweep + rejection", formation: "Sweep within 5 bars with a ≥ 40% rejection wick on the current bar", detect: (f) => (f("sweep_recent") === 1 && (f("lower_wick") ?? 0) >= 0.4 ? 1 : f("sweep_recent") === -1 && (f("upper_wick") ?? 0) >= 0.4 ? -1 : null) },
  { id: "alignment", category: "alignment", name: "Trend alignment (EMA 9/21, EMA50, structure)", formation: "EMA9/21 state, side of EMA50 and structural trend all agree. Single-timeframe proxy for multi-timeframe alignment.", detect: (f) => { const a = s(f("ema_cross")); return a !== 0 && a === s(f("ema50_dist")) && a === s(f("struct_trend")) ? a : null; } },
];

export interface PatternOccurrence {
  index: number;
  time: number;
  direction: -1 | 0 | 1;
  forwardReturn: number;
  mfe: number;
  mae: number;
  regime: RegimeCode;
}

export interface PatternStats {
  id: string;
  name: string;
  category: PatternCategory;
  formation: string;
  timeframe: string;
  occurrences: number;
  directional: boolean;
  /** Mean signed forward log return (absolute for non-directional patterns). */
  meanForward: number | null;
  medianForward: number | null;
  positiveRate: number | null;
  positiveCI95: [number, number] | null;
  baseRate: number | null;
  avgMfe: number | null;
  avgMae: number | null;
  distribution: Histogram;
  regimes: Record<string, number>;
  period: [number, number] | null;
  sufficientSample: boolean;
}

/** Rising-edge occurrences (the bar a pattern forms), outcome over `horizon` bars within [from, to). */
export function discoverPatterns(fs: FeatureSet, candles: Candle[], timeframe: string, horizon: number, range: [number, number], minN = 30): PatternStats[] {
  const close = fs.context.close;
  const out: PatternStats[] = [];
  // Base rate: share of bars whose forward return is positive.
  let pos = 0;
  let tot = 0;
  for (let t = range[0]; t < range[1] - horizon; t++) {
    tot++;
    if (close[t + horizon]! > close[t]!) pos++;
  }
  for (const p of PATTERNS) {
    const occ: PatternOccurrence[] = [];
    let prev: number | null = null;
    for (let t = range[0]; t < range[1] - horizon; t++) {
      const d = p.detect((id) => fs.columns[id]?.[t] ?? null);
      if (d !== null && prev === null) {
        const dir = d;
        const fwd = Math.log(close[t + horizon]! / close[t]!);
        let mfe = 0;
        let mae = 0;
        for (let k = t + 1; k <= t + horizon; k++) {
          const up = (candles[k]!.high - close[t]!) / close[t]!;
          const dn = (close[t]! - candles[k]!.low) / close[t]!;
          if (dir >= 0) {
            mfe = Math.max(mfe, dir === 0 ? Math.max(up, dn) : up);
            mae = Math.max(mae, dir === 0 ? Math.min(up, dn) : dn);
          } else {
            mfe = Math.max(mfe, dn);
            mae = Math.max(mae, up);
          }
        }
        occ.push({ index: t, time: fs.context.time[t]!, direction: dir, forwardReturn: dir === 0 ? Math.abs(fwd) : dir * fwd, mfe, mae, regime: fs.context.regime[t]! });
      }
      prev = d;
    }
    const fr = occ.map((o) => o.forwardReturn);
    const directional = occ.some((o) => o.direction !== 0);
    const wins = directional ? occ.filter((o) => o.forwardReturn > 0).length : 0;
    const regimes: Record<string, number> = {};
    for (const o of occ) regimes[o.regime] = (regimes[o.regime] ?? 0) + 1;
    out.push({
      id: p.id,
      name: p.name,
      category: p.category,
      formation: p.formation,
      timeframe,
      occurrences: occ.length,
      directional,
      meanForward: mean(fr),
      medianForward: median(fr),
      positiveRate: directional && occ.length ? wins / occ.length : null,
      positiveCI95: directional ? wilson(wins, occ.length) : null,
      baseRate: tot ? pos / tot : null,
      avgMfe: mean(occ.map((o) => o.mfe)),
      avgMae: mean(occ.map((o) => o.mae)),
      distribution: histogram(fr, 16),
      regimes,
      period: occ.length ? [occ[0]!.time, occ.at(-1)!.time] : null,
      sufficientSample: occ.length >= minN,
    });
  }
  return out;
}
