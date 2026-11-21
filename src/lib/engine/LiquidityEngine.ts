import { atr, lastValue } from "../analysis/indicators";
import type { Candle } from "../market/types";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import { detectSignificantSwings, type SwingPoint } from "./MarketStructureEngine";
import type { Side, Timeframe } from "./types";

export interface LiquidityPool {
  side: "buy-side" | "sell-side";
  price: number;
  /** Time of the most recent swing forming the pool, UTC seconds. */
  time: number;
  index: number;
  timeframe: Timeframe;
  source: "swing-high" | "swing-low" | "equal-highs" | "equal-lows";
  touches: number;
}

export interface SweepEvent {
  direction: Side;
  level: number;
  poolSource: LiquidityPool["source"];
  time: number;
  index: number;
  penetration: number;
  rejectionWickRatio: number;
  status: "confirmed" | "candidate";
  method: string;
}

export interface BreakoutEvent {
  direction: Side;
  level: number;
  time: number;
  index: number;
  kind: "breakout" | "false-breakout" | "pending";
}

export interface LiquidityAnalysis {
  available: boolean;
  reason: string | null;
  timeframe: Timeframe;
  windowBars: number;
  atr: number | null;
  pools: LiquidityPool[];
  nearestBuySide: LiquidityPool | null;
  nearestSellSide: LiquidityPool | null;
  sweep: SweepEvent | null;
  breakouts: BreakoutEvent[];
}

/** Swing highs/lows become liquidity pools; two swings within `tolerance` merge into equal highs/lows. */
export function findLiquidityPools(swings: SwingPoint[], timeframe: Timeframe, tolerance: number): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  for (const type of ["high", "low"] as const) {
    const list = swings.filter((s) => s.type === type);
    const used = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      if (used.has(i)) continue;
      const group = [list[i]!];
      for (let k = i + 1; k < list.length; k++) {
        if (!used.has(k) && Math.abs(list[k]!.price - list[i]!.price) <= tolerance) {
          group.push(list[k]!);
          used.add(k);
        }
      }
      const latest = group.at(-1)!;
      const price = type === "high" ? Math.max(...group.map((g) => g.price)) : Math.min(...group.map((g) => g.price));
      pools.push({
        side: type === "high" ? "buy-side" : "sell-side",
        price,
        time: latest.time,
        index: latest.index,
        timeframe,
        source: group.length > 1 ? (type === "high" ? "equal-highs" : "equal-lows") : type === "high" ? "swing-high" : "swing-low",
        touches: group.length,
      });
    }
  }
  return pools.sort((a, b) => a.index - b.index);
}

/**
 * Sweep-and-rejection: within the last `windowBars` completed bars a bar trades through an
 * untaken pool by at least `minPenetration`, closes back on the origin side, and leaves a
 * rejection wick beyond the level of at least `minRejectionWickRatio` of its range. A wick
 * alone is never enough. "Confirmed" when the next completed bar also closes on the origin side.
 */
export function detectLiquiditySweep(candles: Candle[], pools: LiquidityPool[], cfg: EngineConfig["liquidity"], atr14: number, lookback: number): SweepEvent | null {
  const start = Math.max(0, candles.length - cfg.windowBars);
  const method = `Penetration ≥ ${cfg.minPenetrationAtr}×ATR, close back inside, rejection wick ≥ ${cfg.minRejectionWickRatio * 100}% of range`;
  for (let j = candles.length - 1; j >= start; j--) {
    const c = candles[j]!;
    const range = c.high - c.low;
    if (range <= 0) continue;
    for (const pool of [...pools].reverse()) {
      if (pool.index + lookback >= j) continue;
      // The pool must still be untaken before bar j.
      const between = candles.slice(pool.index + 1, j);
      if (pool.side === "sell-side") {
        if (between.some((b) => b.low < pool.price)) continue;
        const pen = pool.price - c.low;
        const wick = Math.min(c.open, c.close) - c.low;
        if (pen >= cfg.minPenetrationAtr * atr14 && c.close > pool.price && wick / range >= cfg.minRejectionWickRatio) {
          const next = candles[j + 1];
          return { direction: "bullish", level: pool.price, poolSource: pool.source, time: c.time, index: j, penetration: pen, rejectionWickRatio: wick / range, status: next && next.close > pool.price ? "confirmed" : "candidate", method };
        }
      } else {
        if (between.some((b) => b.high > pool.price)) continue;
        const pen = c.high - pool.price;
        const wick = c.high - Math.max(c.open, c.close);
        if (pen >= cfg.minPenetrationAtr * atr14 && c.close < pool.price && wick / range >= cfg.minRejectionWickRatio) {
          const next = candles[j + 1];
          return { direction: "bearish", level: pool.price, poolSource: pool.source, time: c.time, index: j, penetration: pen, rejectionWickRatio: wick / range, status: next && next.close < pool.price ? "confirmed" : "candidate", method };
        }
      }
    }
  }
  return null;
}

/**
 * Close-based breakouts through pools in the window. Held for `holdBars` closes → breakout;
 * closed back inside within that span → false breakout; otherwise pending.
 */
export function classifyBreakouts(candles: Candle[], pools: LiquidityPool[], windowBars: number, holdBars: number): BreakoutEvent[] {
  const out: BreakoutEvent[] = [];
  const start = Math.max(1, candles.length - windowBars);
  for (const pool of pools) {
    for (let j = Math.max(start, pool.index + 1); j < candles.length; j++) {
      const c = candles[j]!;
      const prev = candles[j - 1]!;
      const up = pool.side === "buy-side" && prev.close <= pool.price && c.close > pool.price;
      const down = pool.side === "sell-side" && prev.close >= pool.price && c.close < pool.price;
      if (!up && !down) continue;
      const after = candles.slice(j + 1, j + 1 + holdBars);
      const failed = after.some((a) => (up ? a.close <= pool.price : a.close >= pool.price));
      out.push({ direction: up ? "bullish" : "bearish", level: pool.price, time: c.time, index: j, kind: failed ? "false-breakout" : after.length >= holdBars ? "breakout" : "pending" });
      break;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

export function analyzeLiquidity(q: TimeframeQuality, cfg: EngineConfig): LiquidityAnalysis {
  const base: LiquidityAnalysis = { available: false, reason: null, timeframe: q.timeframe, windowBars: cfg.liquidity.windowBars, atr: null, pools: [], nearestBuySide: null, nearestSellSide: null, sweep: null, breakouts: [] };
  if (!q.sufficient) return { ...base, reason: `${q.candles.length}/${q.minBars} completed ${q.timeframe} bars` };
  const candles = q.candles.slice(-cfg.patternBars);
  const atr14 = lastValue(atr(candles, 14));
  if (atr14 === null || atr14 <= 0) return { ...base, reason: "ATR unavailable" };
  const { lookback, minAtr } = cfg.swing[q.timeframe];
  const swings = detectSignificantSwings(candles, lookback, minAtr * atr14);
  const pools = findLiquidityPools(swings, q.timeframe, cfg.liquidity.equalTolAtr * atr14);
  const price = candles.at(-1)!.close;
  const sweep = detectLiquiditySweep(candles, pools, cfg.liquidity, atr14, lookback);
  const breakouts = classifyBreakouts(candles, pools, cfg.liquidity.windowBars, cfg.liquidity.breakoutHoldBars);
  const untaken = (p: LiquidityPool) => !candles.slice(p.index + 1).some((c) => (p.side === "buy-side" ? c.high > p.price : c.low < p.price));
  const above = pools.filter((p) => p.side === "buy-side" && p.price > price && untaken(p)).sort((a, b) => a.price - b.price);
  const below = pools.filter((p) => p.side === "sell-side" && p.price < price && untaken(p)).sort((a, b) => b.price - a.price);
  return { ...base, available: true, atr: atr14, pools, nearestBuySide: above[0] ?? null, nearestSellSide: below[0] ?? null, sweep, breakouts };
}
