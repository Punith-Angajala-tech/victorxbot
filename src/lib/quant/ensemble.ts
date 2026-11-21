import { DEFAULT_CONFIG } from "../engine/config";
import { buildReplayInput, DEFAULT_REPLAY } from "../engine/research/ResearchEvaluator";
import { analyzeMarket } from "../engine/SignalGenerationOrchestrator";
import type { Candle } from "../market/types";
import type { FeatureSet } from "./features";
import { wilson } from "./math";
import { predictRow, type MLExperimentResult } from "./ml/service";
import { PATTERNS } from "./patterns";
import { strategySignals, STRATEGIES } from "./strategies";

/**
 * ModelEnsembleResearchService — compares individual components with a weighted combination on
 * the same evaluation bars. Combining is not assumed to help; the result is reported either way.
 */

export type ComponentId = "four-layer" | "strategies" | "patterns" | "regime" | "ml";

export interface ComponentStats {
  id: ComponentId | "ensemble";
  label: string;
  available: boolean;
  reason: string | null;
  evaluated: number;
  calls: number;
  coverage: number | null;
  hits: number;
  hitRate: number | null;
  hitCI95: [number, number] | null;
  /** Hit-rate standard deviation across 4 sub-periods (lower = more stable). */
  stability: number | null;
  byRegime: Record<string, { calls: number; hitRate: number | null }>;
}

export interface EnsembleResult {
  range: [number, number];
  horizon: number;
  weights: Record<ComponentId, number>;
  threshold: number;
  components: ComponentStats[];
  agreement: { a: ComponentId; b: ComponentId; both: number; agree: number | null }[];
  disagreementFrequency: number | null;
  latest: { index: number; time: number; contributions: { id: ComponentId; call: number | null; weight: number; contribution: number }[]; score: number | null; call: number } | null;
  verdict: string;
}

export const DEFAULT_ENSEMBLE_WEIGHTS: Record<ComponentId, number> = { "four-layer": 0.3, strategies: 0.2, patterns: 0.15, regime: 0.1, ml: 0.25 };
const LABEL: Record<ComponentId, string> = { "four-layer": "Four-layer engine", strategies: "Strategy vote", patterns: "Pattern vote", regime: "Regime direction", ml: "ML model" };
const sg = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);

export function ensembleResearch(p: { fs: FeatureSet; candles: Candle[]; timeframe: string; range: [number, number]; horizon: number; ml: MLExperimentResult | null; weights?: Record<ComponentId, number>; threshold?: number; fourLayerStep?: number; shouldStop?: () => boolean }): EnsembleResult {
  const { fs, candles, range, horizon } = p;
  const weights = p.weights ?? DEFAULT_ENSEMBLE_WEIGHTS;
  const threshold = p.threshold ?? 0.25;
  const close = fs.context.close;
  const end = Math.min(range[1], close.length - horizon);
  const calls: Record<ComponentId, (number | null)[]> = { "four-layer": [], strategies: [], patterns: [], regime: [], ml: [] };
  const reasons: Partial<Record<ComponentId, string>> = {};
  const sigs = STRATEGIES.map((s) => strategySignals(fs, s));
  const step = p.fourLayerStep ?? 5;
  const fourLayerOk = p.timeframe === "1m" && candles.length >= 1500;
  if (!fourLayerOk) reasons["four-layer"] = "The four-layer engine runs on 1m bars with ≥ 1,500 bars of history";
  if (!p.ml?.model) reasons["ml"] = p.ml?.unavailableReason ?? "No trained model";
  for (let t = range[0]; t < end; t++) {
    calls.strategies.push(sg(sigs.reduce((s, x) => s + x[t]!, 0)));
    calls.patterns.push(sg(PATTERNS.reduce((s, pat) => s + (pat.detect((id) => fs.columns[id]?.[t] ?? null) ?? 0), 0)));
    const rg = fs.context.regime[t]!;
    calls.regime.push(rg.includes("UPTREND") ? 1 : rg.includes("DOWNTREND") ? -1 : 0);
    const pr = p.ml?.model ? predictRow(p.ml, fs, t) : null;
    calls.ml.push(pr === null ? null : pr >= 0.55 ? 1 : pr <= 0.45 ? -1 : 0);
    if (fourLayerOk && (t - range[0]) % step === 0 && t >= 1500 && !p.shouldStop?.()) {
      const a = analyzeMarket(buildReplayInput(candles, t, DEFAULT_REPLAY), { ...DEFAULT_CONFIG, requiredTimeframes: ["1m", "5m", "15m"] });
      calls["four-layer"].push(Math.abs(a.confluence.netScore) >= 20 ? sg(a.confluence.netScore) : 0);
    } else calls["four-layer"].push(null);
  }
  const ids = Object.keys(calls) as ComponentId[];
  const ensemble: (number | null)[] = [];
  for (let i = 0; i < end - range[0]; i++) {
    let s = 0;
    let w = 0;
    for (const id of ids) {
      const c = calls[id][i];
      if (c === null || c === undefined || reasons[id]) continue;
      s += weights[id] * c;
      w += weights[id];
    }
    ensemble.push(w ? (Math.abs(s / w) >= threshold ? sg(s) : 0) : null);
  }
  const fwd = (i: number) => sg(close[range[0] + i + horizon]! - close[range[0] + i]!);
  const stats = (id: ComponentId | "ensemble", series: (number | null)[], available: boolean, reason: string | null): ComponentStats => {
    let ev = 0;
    let n = 0;
    let hits = 0;
    const q = Math.floor(series.length / 4);
    const sub = [0, 0, 0, 0].map(() => ({ n: 0, h: 0 }));
    const byRegime: Record<string, { calls: number; hits: number }> = {};
    series.forEach((c, i) => {
      if (c === null) return;
      ev++;
      if (c === 0 || fwd(i) === 0) return;
      n++;
      const hit = c === fwd(i);
      if (hit) hits++;
      const sIdx = Math.min(3, Math.floor(i / Math.max(1, q)));
      sub[sIdx]!.n++;
      if (hit) sub[sIdx]!.h++;
      const rg = fs.context.regime[range[0] + i]!;
      byRegime[rg] ??= { calls: 0, hits: 0 };
      byRegime[rg].calls++;
      if (hit) byRegime[rg].hits++;
    });
    const rates = sub.filter((s) => s.n >= 10).map((s) => s.h / s.n);
    const m = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
    return {
      id,
      label: id === "ensemble" ? "Weighted ensemble" : LABEL[id],
      available,
      reason,
      evaluated: ev,
      calls: n,
      coverage: ev ? n / ev : null,
      hits,
      hitRate: n ? hits / n : null,
      hitCI95: wilson(hits, n),
      stability: m !== null && rates.length > 1 ? Math.sqrt(rates.reduce((s, r) => s + (r - m) ** 2, 0) / (rates.length - 1)) : null,
      byRegime: Object.fromEntries(Object.entries(byRegime).map(([k, v]) => [k, { calls: v.calls, hitRate: v.calls ? v.hits / v.calls : null }])),
    };
  };
  const components = [...ids.map((id) => stats(id, reasons[id] ? [] : calls[id], !reasons[id], reasons[id] ?? null)), stats("ensemble", ensemble, true, null)];
  const agreement: EnsembleResult["agreement"] = [];
  let pairsBoth = 0;
  let pairsDis = 0;
  for (let a = 0; a < ids.length; a++)
    for (let b = a + 1; b < ids.length; b++) {
      if (reasons[ids[a]!] || reasons[ids[b]!]) continue;
      let both = 0;
      let agree = 0;
      calls[ids[a]!].forEach((x, i) => {
        const y = calls[ids[b]!][i];
        if (x && y) {
          both++;
          if (x === y) agree++;
        }
      });
      pairsBoth += both;
      pairsDis += both - agree;
      agreement.push({ a: ids[a]!, b: ids[b]!, both, agree: both ? agree / both : null });
    }
  const li = end - range[0] - 1;
  const latest =
    li >= 0
      ? {
          index: range[0] + li,
          time: fs.context.time[range[0] + li]!,
          contributions: ids.map((id) => {
            const c = reasons[id] ? null : (calls[id][li] ?? null);
            return { id, call: c, weight: weights[id], contribution: c === null ? 0 : weights[id] * c };
          }),
          score: (() => {
            const act = ids.filter((id) => !reasons[id] && calls[id][li] != null);
            const w = act.reduce((s, id) => s + weights[id], 0);
            return w ? act.reduce((s, id) => s + weights[id] * calls[id][li]!, 0) / w : null;
          })(),
          call: ensemble[li] ?? 0,
        }
      : null;
  const ens = components.at(-1)!;
  const bestSingle = components.slice(0, -1).filter((c) => c.available && c.calls >= 30).sort((a, b) => (b.hitRate ?? 0) - (a.hitRate ?? 0))[0];
  const verdict = !bestSingle || ens.hitRate === null ? "Not enough directional calls to compare the ensemble with single components." : (ens.hitCI95?.[0] ?? 0) > (bestSingle.hitCI95?.[1] ?? 1) ? `Ensemble hit rate ${(ens.hitRate * 100).toFixed(1)}% is above the best single component (${bestSingle.label}) beyond its interval.` : `Ensemble ${(ens.hitRate * 100).toFixed(1)}% vs best single ${bestSingle.label} ${((bestSingle.hitRate ?? 0) * 100).toFixed(1)}% — intervals overlap; combining does not demonstrably improve results.`;
  return { range: [range[0], end], horizon, weights, threshold, components, agreement, disagreementFrequency: pairsBoth ? pairsDis / pairsBoth : null, latest, verdict };
}
