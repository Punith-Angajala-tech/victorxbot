import type { Series } from "../analysis/indicators";
import type { Candle } from "../market/types";
import type { QuantConfig } from "./config";
import type { RegimeCode } from "./features";
import { mean, median, quantile, rng, std, wilson } from "./math";
import { histogram, type Histogram } from "./stats";

/**
 * QuantBacktestingService. Signal at the close of bar t → fill at the open of t+1 (no same-bar
 * execution). Returns are position-independent percentages net of spread and slippage. One
 * position per strategy at a time. A stop and target touched in the same bar counts as the stop.
 */

export interface BacktestTrade {
  strategyId: string;
  direction: 1 | -1;
  signalIndex: number;
  entryIndex: number;
  exitIndex: number;
  time: number;
  entry: number;
  exit: number;
  grossReturn: number;
  cost: number;
  netReturn: number;
  /** Max favourable / adverse excursion as fractions of entry. */
  mfe: number;
  mae: number;
  exitReason: "target" | "stop" | "time" | "range-end";
  holdBars: number;
  regime: RegimeCode;
  session: string;
}

export interface ExitModel {
  stopAtr: number;
  targetAtr: number;
  maxHold: number;
}

export function costFraction(costs: QuantConfig["costs"]): number {
  return costs.spreadBps / 1e4 + (2 * costs.slippageBps) / 1e4;
}

export function backtest(p: {
  strategyId: string;
  candles: Candle[];
  signals: (-1 | 0 | 1)[];
  atr: Series;
  exits: ExitModel;
  costs: QuantConfig["costs"];
  range: [number, number];
  regime: RegimeCode[];
  session: string[];
}): BacktestTrade[] {
  const { candles: c, signals, atr: A, exits, range } = p;
  const trades: BacktestTrade[] = [];
  const cost = costFraction(p.costs);
  let t = range[0];
  while (t < range[1] - 1) {
    const dir = signals[t];
    const a = A[t];
    if (!dir || a == null) {
      t++;
      continue;
    }
    const ei = t + 1;
    const entry = c[ei]!.open;
    const stop = entry - dir * exits.stopAtr * a;
    const target = entry + dir * exits.targetAtr * a;
    let exit = c[ei]!.close;
    let xi = ei;
    let reason: BacktestTrade["exitReason"] = "time";
    let mfe = 0;
    let mae = 0;
    const last = Math.min(range[1] - 1, ei + exits.maxHold - 1);
    for (let k = ei; k <= last; k++) {
      const b = c[k]!;
      const fav = dir > 0 ? (b.high - entry) / entry : (entry - b.low) / entry;
      const adv = dir > 0 ? (entry - b.low) / entry : (b.high - entry) / entry;
      mfe = Math.max(mfe, fav);
      mae = Math.max(mae, adv);
      const hitStop = dir > 0 ? b.low <= stop : b.high >= stop;
      const hitTarget = dir > 0 ? b.high >= target : b.low <= target;
      xi = k;
      if (hitStop) {
        exit = stop;
        reason = "stop";
        break;
      }
      if (hitTarget) {
        exit = target;
        reason = "target";
        break;
      }
      exit = b.close;
      if (k === last) reason = last === range[1] - 1 && k < ei + exits.maxHold - 1 ? "range-end" : "time";
    }
    const gross = (dir * (exit - entry)) / entry;
    trades.push({ strategyId: p.strategyId, direction: dir, signalIndex: t, entryIndex: ei, exitIndex: xi, time: c[ei]!.time, entry, exit, grossReturn: gross, cost, netReturn: gross - cost, mfe, mae, exitReason: reason, holdBars: xi - ei + 1, regime: p.regime[t] ?? "UNKNOWN", session: p.session[t] ?? "—" });
    t = xi + 1;
  }
  return trades;
}

export interface PerformanceMetrics {
  trades: number;
  totalReturn: number;
  compoundedReturn: number;
  averageReturn: number | null;
  medianReturn: number | null;
  winRate: number | null;
  winRateCI95: [number, number] | null;
  lossRate: number | null;
  profitFactor: number | null;
  maxDrawdown: number;
  averageDrawdown: number;
  /** mean / std of per-trade returns — not annualised. */
  sharpePerTrade: number | null;
  sortinoPerTrade: number | null;
  expectancy: number | null;
  /** Bootstrap 95% CI of the mean trade return. */
  expectancyCI95: [number, number] | null;
  avgMfe: number | null;
  avgMae: number | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  distribution: Histogram;
  sufficientSample: boolean;
  note: string;
}

export function bootstrapMeanCI(xs: number[], iterations: number, seed: number): [number, number] | null {
  if (xs.length < 2) return null;
  const r = rng(seed);
  const means: number[] = [];
  for (let k = 0; k < iterations; k++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(r() * xs.length)]!;
    means.push(s / xs.length);
  }
  return [quantile(means, 0.025)!, quantile(means, 0.975)!];
}

export function drawdowns(returns: number[]): { curve: number[]; equity: number[]; max: number; average: number } {
  let eq = 0;
  let peak = 0;
  const curve: number[] = [];
  const equity: number[] = [];
  for (const r of returns) {
    eq += r;
    peak = Math.max(peak, eq);
    equity.push(eq);
    curve.push(eq - peak);
  }
  const dd = curve.filter((d) => d < 0);
  return { curve, equity, max: curve.length ? -Math.min(0, ...curve) : 0, average: dd.length ? -(dd.reduce((a, b) => a + b, 0) / dd.length) : 0 };
}

export function performance(trades: BacktestTrade[], minTrades: number, seed = 1, bootstrap = 500): PerformanceMetrics {
  const rs = trades.map((t) => t.netReturn);
  const n = rs.length;
  const wins = rs.filter((r) => r > 0).length;
  const gw = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const gl = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  const s = std(rs);
  const m = mean(rs);
  const down = rs.filter((r) => r < 0);
  const dstd = down.length > 1 ? Math.sqrt(down.reduce((a, r) => a + r * r, 0) / down.length) : null;
  let cw = 0;
  let cl = 0;
  let mw = 0;
  let ml = 0;
  for (const r of rs) {
    if (r > 0) {
      cw++;
      cl = 0;
    } else {
      cl++;
      cw = 0;
    }
    mw = Math.max(mw, cw);
    ml = Math.max(ml, cl);
  }
  const dd = drawdowns(rs);
  return {
    trades: n,
    totalReturn: rs.reduce((a, b) => a + b, 0),
    compoundedReturn: rs.reduce((a, r) => a * (1 + r), 1) - 1,
    averageReturn: m,
    medianReturn: median(rs),
    winRate: n ? wins / n : null,
    winRateCI95: wilson(wins, n),
    lossRate: n ? (n - wins) / n : null,
    profitFactor: gl > 0 ? gw / gl : null,
    maxDrawdown: dd.max,
    averageDrawdown: dd.average,
    sharpePerTrade: m !== null && s ? m / s : null,
    sortinoPerTrade: m !== null && dstd ? m / dstd : null,
    expectancy: m,
    expectancyCI95: bootstrapMeanCI(rs, bootstrap, seed),
    avgMfe: mean(trades.map((t) => t.mfe)),
    avgMae: mean(trades.map((t) => t.mae)),
    maxConsecutiveWins: mw,
    maxConsecutiveLosses: ml,
    distribution: histogram(rs, 20),
    sufficientSample: n >= minTrades,
    note: n >= minTrades ? "Win rate alone does not establish quality — read expectancy and its interval." : `Only ${n} trades (< ${minTrades}); metrics are descriptive, not evidence.`,
  };
}

export function breakdown(trades: BacktestTrade[], key: (t: BacktestTrade) => string, minTrades: number): { key: string; metrics: PerformanceMetrics }[] {
  const groups = new Map<string, BacktestTrade[]>();
  for (const t of trades) {
    const k = key(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  return [...groups.entries()].map(([k, ts]) => ({ key: k, metrics: performance(ts, minTrades, 1, 200) })).sort((a, b) => b.metrics.trades - a.metrics.trades);
}
