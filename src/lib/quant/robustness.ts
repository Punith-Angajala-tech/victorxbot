import type { Candle } from "../market/types";
import { backtest, drawdowns, performance, type BacktestTrade } from "./backtest";
import type { QuantConfig } from "./config";
import type { FeatureSet } from "./features";
import { kurtosis, mean, normalCdf, normalInv, quantile, rng, shuffled, skewness, std, variance } from "./math";
import { strategySignals, type StrategyDefinition } from "./strategies";

/**
 * ModelRobustnessService — parameter perturbation, bootstrap and Monte Carlo resampling,
 * Deflated Sharpe Ratio (Bailey & López de Prado 2014) and Probability of Backtest Overfitting
 * via combinatorially symmetric cross-validation (CSCV).
 */

const EULER = 0.5772156649015329;

/** Expected maximum Sharpe among N independent trials with Sharpe variance `varSR` (null model SR = 0). */
export function expectedMaxSharpe(varSR: number, trials: number): number {
  if (trials < 2) return 0;
  return Math.sqrt(varSR) * ((1 - EULER) * normalInv(1 - 1 / trials) + EULER * normalInv(1 - 1 / (trials * Math.E)));
}

/** Deflated Sharpe Ratio: P(true SR > SR₀) after adjusting for the number of trials, skew and kurtosis. */
export function deflatedSharpe(sr: number, T: number, skew: number, excessKurt: number, varSR: number, trials: number): { dsr: number | null; sr0: number } {
  const sr0 = expectedMaxSharpe(varSR, trials);
  if (T < 3) return { dsr: null, sr0 };
  const denom = 1 - skew * sr + ((excessKurt + 3 - 1) / 4) * sr * sr;
  if (denom <= 0) return { dsr: null, sr0 };
  return { dsr: normalCdf(((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(denom)), sr0 };
}

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const rec = (start: number, acc: number[]) => {
    if (acc.length === k) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i < n; i++) {
      acc.push(i);
      rec(i + 1, acc);
      acc.pop();
    }
  };
  rec(0, []);
  return out;
}

/**
 * PBO by CSCV. `M[block][variant]` = performance of each variant in each time block. For every
 * split of blocks into equal halves, pick the in-sample best variant and record its relative
 * out-of-sample rank; PBO is the share of splits where it falls at or below the median.
 */
export function probabilityOfBacktestOverfitting(M: number[][]): { pbo: number | null; splits: number; logits: number[] } {
  const S = M.length;
  const N = M[0]?.length ?? 0;
  if (S < 4 || S % 2 || N < 2) return { pbo: null, splits: 0, logits: [] };
  const combos = combinations(S, S / 2);
  const logits: number[] = [];
  for (const is of combos) {
    const oos = Array.from({ length: S }, (_, i) => i).filter((i) => !is.includes(i));
    const perf = (blocks: number[], v: number) => blocks.reduce((s, b) => s + M[b]![v]!, 0);
    let best = 0;
    for (let v = 1; v < N; v++) if (perf(is, v) > perf(is, best)) best = v;
    const o = Array.from({ length: N }, (_, v) => perf(oos, v));
    const rank = o.filter((x) => x < o[best]!).length + 0.5 * (o.filter((x) => x === o[best]!).length - 1) + 1;
    const w = rank / (N + 1);
    logits.push(Math.log(w / (1 - w)));
  }
  return { pbo: logits.filter((l) => l <= 0).length / logits.length, splits: logits.length, logits };
}

export interface PerturbationResult {
  param: string;
  value: number;
  expectancy: number | null;
  trades: number;
}

export interface StrategyRobustness {
  strategyId: string;
  perturbations: PerturbationResult[];
  baseExpectancy: number | null;
  signFlips: number;
  fragile: boolean;
  monteCarloMaxDD: { p50: number | null; p95: number | null };
  periodExpectancy: (number | null)[];
  inSampleExpectancy: number | null;
  outOfSampleExpectancy: number | null;
  degradation: number | null;
  sharpePerTrade: number | null;
  deflatedSharpe: number | null;
  sr0: number | null;
  trials: number;
  sampleAdequate: boolean;
  verdict: "stable" | "unstable" | "insufficient";
  reasons: string[];
}

export function variantTrades(fs: FeatureSet, candles: Candle[], s: StrategyDefinition, params: Record<string, number>, cfg: QuantConfig, range: [number, number]): BacktestTrade[] {
  return backtest({ strategyId: s.id, candles, signals: strategySignals(fs, s, params), atr: fs.context.atr, exits: s.exits, costs: cfg.costs, range, regime: fs.context.regime, session: fs.context.session });
}

export function strategyRobustness(fs: FeatureSet, candles: Candle[], s: StrategyDefinition, cfg: QuantConfig, range: [number, number], allVariantSharpes: number[], trials: number): StrategyRobustness {
  const base = variantTrades(fs, candles, s, s.params, cfg, range);
  const pm = performance(base, cfg.minTrades, 3, 200);
  const perturbations: PerturbationResult[] = [];
  for (const [k, v] of Object.entries(s.params)) {
    for (const f of [1 - cfg.robustness.perturbation, 1 + cfg.robustness.perturbation]) {
      const t = variantTrades(fs, candles, s, { ...s.params, [k]: v * f }, cfg, range);
      perturbations.push({ param: k, value: v * f, expectancy: mean(t.map((x) => x.netReturn)), trades: t.length });
    }
  }
  const be = pm.expectancy;
  const signFlips = be === null ? 0 : perturbations.filter((p) => p.expectancy !== null && Math.sign(p.expectancy) !== Math.sign(be)).length;
  const fragile = perturbations.length > 0 && signFlips >= Math.ceil(perturbations.length / 2);

  const rs = base.map((t) => t.netReturn);
  const r = rng(17);
  const dds: number[] = [];
  for (let k = 0; k < cfg.robustness.monteCarlo && rs.length > 1; k++) dds.push(drawdowns(shuffled(rs, r)).max);

  const len = range[1] - range[0];
  const third = Math.floor(len / 3);
  const periodExpectancy = [0, 1, 2].map((p) => mean(base.filter((t) => t.signalIndex >= range[0] + p * third && t.signalIndex < range[0] + (p + 1) * third).map((t) => t.netReturn)));
  const cut = range[0] + Math.floor(len * 0.7);
  const isE = mean(base.filter((t) => t.signalIndex < cut).map((t) => t.netReturn));
  const oosE = mean(base.filter((t) => t.signalIndex >= cut).map((t) => t.netReturn));
  const degradation = isE !== null && oosE !== null && isE > 0 ? 1 - oosE / isE : null;
  const sr = pm.sharpePerTrade;
  const vSR = variance(allVariantSharpes) ?? 0;
  const ds = sr !== null && rs.length > 2 ? deflatedSharpe(sr, rs.length, skewness(rs) ?? 0, kurtosis(rs) ?? 0, vSR, trials) : { dsr: null, sr0: expectedMaxSharpe(vSR, trials) };

  const reasons: string[] = [];
  const adequate = base.length >= cfg.minTrades;
  if (!adequate) reasons.push(`${base.length} trades < ${cfg.minTrades}`);
  if (fragile) reasons.push(`Expectancy changes sign in ${signFlips}/${perturbations.length} ±${cfg.robustness.perturbation * 100}% parameter perturbations`);
  if (oosE !== null && oosE <= 0) reasons.push("Non-positive expectancy in the last 30% of the period");
  if (degradation !== null && degradation > cfg.promotion.maxDegradation) reasons.push(`Performance degrades ${(degradation * 100).toFixed(0)}% out of sample`);
  if (ds.dsr !== null && ds.dsr < cfg.promotion.minDeflatedSharpe) reasons.push(`Deflated Sharpe ${ds.dsr.toFixed(2)} < ${cfg.promotion.minDeflatedSharpe} after ${trials} trials`);
  if ((pm.expectancyCI95?.[0] ?? -1) <= 0) reasons.push("Expectancy 95% interval includes zero");
  return {
    strategyId: s.id,
    perturbations,
    baseExpectancy: be,
    signFlips,
    fragile,
    monteCarloMaxDD: { p50: quantile(dds, 0.5), p95: quantile(dds, 0.95) },
    periodExpectancy,
    inSampleExpectancy: isE,
    outOfSampleExpectancy: oosE,
    degradation,
    sharpePerTrade: sr,
    deflatedSharpe: ds.dsr,
    sr0: ds.sr0,
    trials,
    sampleAdequate: adequate,
    verdict: !adequate ? "insufficient" : reasons.length ? "unstable" : "stable",
    reasons,
  };
}

/** Block-performance matrix for PBO: rows = time blocks, columns = strategy variants. */
export function blockMatrix(variants: BacktestTrade[][], range: [number, number], blocks: number): number[][] {
  const size = (range[1] - range[0]) / blocks;
  return Array.from({ length: blocks }, (_, b) => variants.map((ts) => ts.filter((t) => t.signalIndex >= range[0] + b * size && t.signalIndex < range[0] + (b + 1) * size).reduce((s, t) => s + t.netReturn, 0)));
}

/** Population stability index between two samples (drift). > 0.25 is conventionally a large shift. */
export function psi(expected: number[], actual: number[], bins = 10): number | null {
  if (expected.length < 20 || actual.length < 20) return null;
  const edges = Array.from({ length: bins - 1 }, (_, i) => quantile(expected, (i + 1) / bins)!);
  const bucket = (xs: number[]) => {
    const c = new Array<number>(bins).fill(0);
    for (const x of xs) {
      let b = 0;
      while (b < edges.length && x > edges[b]!) b++;
      c[b]!++;
    }
    return c.map((v) => Math.max(1e-4, v / xs.length));
  };
  const e = bucket(expected);
  const a = bucket(actual);
  return e.reduce((s, ev, i) => s + (a[i]! - ev) * Math.log(a[i]! / ev), 0);
}

export const sharpe = (rs: number[]) => {
  const m = mean(rs);
  const s = std(rs);
  return m !== null && s ? m / s : null;
};
