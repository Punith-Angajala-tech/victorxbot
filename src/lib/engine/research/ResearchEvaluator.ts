import type { Candle, Provenance } from "../../market/types";
import { resolveConfig, type EngineConfig } from "../config";
import { generateSignal, toPrior, type SignalAnalysis } from "../SignalGenerationOrchestrator";
import type { PriorSignal } from "../SignalValidationEngine";
import { aggregateCompleted } from "../timeframes";
import { TIMEFRAMES, type EngineInput, type Timeframe, type TimeframeInput } from "../types";

/**
 * Historical replay, walk-forward and out-of-sample evaluation for research only.
 * Replay has no historical ticks, so Layer 4 is unavailable and signals need agreement
 * from the other three layers. Nothing here is a performance claim.
 */

export interface CostModel {
  /** Round-trip spread in price units. */
  spread: number;
  /** Slippage per fill in price units. */
  slippage: number;
}

export interface ReplayOptions {
  config: EngineConfig;
  costs: CostModel;
  /** Evaluate every N bars. */
  stepBars: number;
  /** Trailing 1m bars handed to the engine at each step. */
  windowBars: number;
  /** Bars a pending entry may wait for a touch of the entry mid. */
  maxEntryBars: number;
  maxHoldBars: number;
  source: string;
  provenance: Provenance;
}

export const REPLAY_CONFIG = resolveConfig({
  requiredTimeframes: ["1m", "5m", "15m"],
  minBars: { "1m": 120, "5m": 120, "15m": 90, "1h": 400, "4h": 400 },
  regime: { minBars: 90 },
  // Historical replay has no live session context beyond bar timestamps.
  session: { requireSpotMarketOpen: false },
});

export const DEFAULT_REPLAY: ReplayOptions = {
  config: REPLAY_CONFIG,
  costs: { spread: 0.3, slippage: 0.1 },
  stepBars: 5,
  windowBars: 1_500,
  maxEntryBars: 10,
  maxHoldBars: 60,
  source: "Historical replay",
  provenance: "historical",
};

export interface ResearchTrade {
  signalId: string;
  direction: "LONG" | "SHORT";
  signalIndex: number;
  entryIndex: number | null;
  exitIndex: number | null;
  entry: number | null;
  exit: number | null;
  risk: number;
  exitReason: "target1" | "invalidation" | "timeout" | "no-fill";
  /** Net of spread and slippage. */
  rMultiple: number | null;
}

export interface PerformanceReport {
  evaluations: number;
  signals: number;
  noTrades: number;
  trades: number;
  filled: number;
  wins: number;
  losses: number;
  timeouts: number;
  winRate: number | null;
  /** Wilson 95% interval for the win rate. */
  winRateCI95: [number, number] | null;
  avgR: number | null;
  expectancyR: number | null;
  totalR: number;
  profitFactor: number | null;
  maxDrawdownR: number;
  statisticallyMeaningful: boolean;
  note: string;
}

export interface ReplayResult {
  range: [number, number];
  trades: ResearchTrade[];
  signals: SignalAnalysis[];
  report: PerformanceReport;
  costs: CostModel;
}

/**
 * Engine input as it would have looked at the close of bar `endIndex`. Only bars up to
 * and including `endIndex` are visible. The reference price is that bar's close and the
 * spread is the cost-model assumption — labelled historical, never shown as live.
 */
export function buildReplayInput(candles1m: Candle[], endIndex: number, o: Pick<ReplayOptions, "windowBars" | "costs" | "source" | "provenance">): EngineInput {
  const from = Math.max(0, endIndex + 1 - o.windowBars);
  const visible = candles1m.slice(from, endIndex + 1);
  const last = visible.at(-1)!;
  const nowSec = last.time + 60;
  const nowMs = nowSec * 1000;
  const timeframes = {} as Record<Timeframe, TimeframeInput>;
  for (const tf of TIMEFRAMES) {
    const candles = tf === "1m" ? visible : aggregateCompleted(visible, tf, nowSec).candles;
    timeframes[tf] = { timeframe: tf, candles, provenance: o.provenance, source: o.source, fetchedAt: nowMs, error: null, aggregated: tf !== "1m" };
  }
  const half = o.costs.spread / 2;
  return {
    instrument: "XAUUSD",
    dataInstrument: "PAXG/USDT",
    nowMs,
    timeframes,
    ticks: [],
    lastTick: { time: nowMs, bid: last.close - half, ask: last.close + half },
    lastTickAt: nowMs,
    feedConnected: true,
    provenance: o.provenance,
    source: o.source,
  };
}

/** Fill at the entry mid, then first of invalidation / Target 1 / timeout. Same-bar ambiguity counts as a loss. */
export function simulateTrade(candles: Candle[], s: SignalAnalysis, signalIndex: number, endExclusive: number, o: Pick<ReplayOptions, "costs" | "maxEntryBars" | "maxHoldBars">): ResearchTrade {
  const lv = s.levels!;
  const dir = s.signal as "LONG" | "SHORT";
  const sign = dir === "LONG" ? 1 : -1;
  const entryTarget = lv.entryMid!;
  const stop = lv.invalidation!.price;
  const t1 = lv.target1!.price;
  const risk = Math.abs(entryTarget - stop);
  const base: ResearchTrade = { signalId: s.id, direction: dir, signalIndex, entryIndex: null, exitIndex: null, entry: null, exit: null, risk, exitReason: "no-fill", rMultiple: null };
  let entryIndex = -1;
  for (let i = signalIndex + 1; i < Math.min(endExclusive, signalIndex + 1 + o.maxEntryBars); i++) {
    const c = candles[i]!;
    if (c.low <= entryTarget && c.high >= entryTarget) {
      entryIndex = i;
      break;
    }
  }
  if (entryIndex < 0) return base;
  const entry = entryTarget + sign * o.costs.slippage;
  let exit: number | null = null;
  let exitIndex = -1;
  let reason: ResearchTrade["exitReason"] = "timeout";
  const last = Math.min(endExclusive - 1, entryIndex + o.maxHoldBars);
  for (let i = entryIndex; i <= last; i++) {
    const c = candles[i]!;
    const hitStop = dir === "LONG" ? c.low <= stop : c.high >= stop;
    const hitT1 = i > entryIndex && (dir === "LONG" ? c.high >= t1 : c.low <= t1);
    if (hitStop) {
      exit = stop - sign * o.costs.slippage;
      exitIndex = i;
      reason = "invalidation";
      break;
    }
    if (hitT1) {
      exit = t1 - sign * o.costs.slippage;
      exitIndex = i;
      reason = "target1";
      break;
    }
  }
  if (exit === null) {
    exitIndex = last;
    exit = candles[last]!.close - sign * o.costs.slippage;
  }
  const pnl = sign * (exit - entry) - o.costs.spread;
  return { ...base, entryIndex, exitIndex, entry, exit, exitReason: reason, rMultiple: risk > 0 ? pnl / risk : null };
}

export function wilson95(wins: number, n: number): [number, number] | null {
  if (n === 0) return null;
  const z = 1.96;
  const p = wins / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

export const MIN_MEANINGFUL_TRADES = 30;

export function performanceReport(trades: ResearchTrade[], evaluations: number, signals: number): PerformanceReport {
  const filled = trades.filter((t) => t.rMultiple !== null);
  const rs = filled.map((t) => t.rMultiple!);
  const wins = rs.filter((r) => r > 0).length;
  const losses = rs.filter((r) => r <= 0).length;
  const gross = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const grossLoss = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  let peak = 0;
  let eq = 0;
  let dd = 0;
  for (const r of rs) {
    eq += r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const totalR = rs.reduce((a, b) => a + b, 0);
  const meaningful = filled.length >= MIN_MEANINGFUL_TRADES;
  return {
    evaluations,
    signals,
    noTrades: evaluations - signals,
    trades: trades.length,
    filled: filled.length,
    wins,
    losses,
    timeouts: filled.filter((t) => t.exitReason === "timeout").length,
    winRate: filled.length ? wins / filled.length : null,
    winRateCI95: wilson95(wins, filled.length),
    avgR: filled.length ? totalR / filled.length : null,
    expectancyR: filled.length ? totalR / filled.length : null,
    totalR,
    profitFactor: grossLoss > 0 ? gross / grossLoss : null,
    maxDrawdownR: dd,
    statisticallyMeaningful: meaningful,
    note: meaningful ? "Sample size meets the minimum for reporting; still not a guarantee of future results." : `Only ${filled.length} filled trades — below ${MIN_MEANINGFUL_TRADES}; no performance conclusion can be drawn.`,
  };
}

/** Step through bars in [start, end), generating signals with only past data and simulating each inside the range. */
export function replay(candles: Candle[], start: number, end: number, opts: Partial<ReplayOptions> = {}): ReplayResult {
  const o = { ...DEFAULT_REPLAY, ...opts };
  const trades: ResearchTrade[] = [];
  const signals: SignalAnalysis[] = [];
  const priors: PriorSignal[] = [];
  let evaluations = 0;
  let busyUntil = -1;
  for (let i = start; i < end; i += o.stepBars) {
    if (i <= busyUntil) continue;
    const s = generateSignal(buildReplayInput(candles, i, o), o.config, priors);
    evaluations++;
    if (s.signal === "NO TRADE" || !s.levels) continue;
    signals.push(s);
    priors.unshift(toPrior(s));
    const t = simulateTrade(candles, s, i, end, o);
    trades.push(t);
    busyUntil = t.exitIndex ?? i + o.maxEntryBars;
  }
  return { range: [start, end], trades, signals, report: performanceReport(trades, evaluations, signals.length), costs: o.costs };
}

export interface WalkForwardFold {
  inSample: [number, number];
  outOfSample: [number, number];
  chosenThreshold: number;
  inSampleReport: PerformanceReport;
  outOfSampleReport: PerformanceReport;
}

export interface WalkForwardResult {
  folds: WalkForwardFold[];
  outOfSample: PerformanceReport;
  thresholds: number[];
}

/**
 * Rolling walk-forward: the evidence threshold is chosen on each in-sample segment only,
 * then applied unchanged to the next, later segment. Segments never overlap.
 */
export function walkForward(candles: Candle[], p: { start: number; segments: number; thresholds: number[]; opts?: Partial<ReplayOptions> }): WalkForwardResult {
  const base = { ...DEFAULT_REPLAY, ...p.opts };
  const len = Math.floor((candles.length - p.start) / p.segments);
  const folds: WalkForwardFold[] = [];
  const oosTrades: ResearchTrade[] = [];
  let oosEval = 0;
  let oosSignals = 0;
  for (let k = 0; k + 1 < p.segments; k++) {
    const is: [number, number] = [p.start + k * len, p.start + (k + 1) * len];
    const oos: [number, number] = [is[1], is[1] + len];
    let best: { th: number; rep: PerformanceReport } | null = null;
    for (const th of p.thresholds) {
      const cfg = resolveConfig({ ...base.config, decision: { ...base.config.decision, minEvidenceScore: th } });
      const rep = replay(candles, is[0], is[1], { ...base, config: cfg }).report;
      const score = rep.expectancyR ?? -Infinity;
      const bestScore = best?.rep.expectancyR ?? -Infinity;
      if (!best || score > bestScore || (score === bestScore && th > best.th)) best = { th, rep };
    }
    const chosen = best!;
    const cfg = resolveConfig({ ...base.config, decision: { ...base.config.decision, minEvidenceScore: chosen.th } });
    const out = replay(candles, oos[0], oos[1], { ...base, config: cfg });
    oosTrades.push(...out.trades);
    oosEval += out.report.evaluations;
    oosSignals += out.report.signals;
    folds.push({ inSample: is, outOfSample: oos, chosenThreshold: chosen.th, inSampleReport: chosen.rep, outOfSampleReport: out.report });
  }
  return { folds, outOfSample: performanceReport(oosTrades, oosEval, oosSignals), thresholds: p.thresholds };
}
