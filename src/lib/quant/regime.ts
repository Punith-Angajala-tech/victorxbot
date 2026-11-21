import { performance, type BacktestTrade, type PerformanceMetrics } from "./backtest";
import type { QuantConfig } from "./config";
import type { FeatureSet, RegimeCode } from "./features";
import { permutationImportance } from "./explain";
import { wilson } from "./math";
import type { MLExperimentResult } from "./ml/service";

/**
 * AdaptiveRegimeResearchService — how strategies and models behave per market regime.
 * Suggestions are research notes only: they never change production thresholds.
 */

export const REGIMES: RegimeCode[] = ["STRONG UPTREND", "WEAK UPTREND", "STRONG DOWNTREND", "WEAK DOWNTREND", "RANGING", "HIGH VOLATILITY", "LOW VOLATILITY", "TRANSITIONAL", "UNKNOWN"];

export interface RegimeModelStats {
  n: number;
  accuracy: number | null;
  accuracyCI95: [number, number] | null;
  errorRate: number | null;
  /** FP / (FP + TN): predicted up when the label was down. */
  falsePositiveRate: number | null;
  topFeatures: { feature: string; importance: number }[];
  sufficient: boolean;
}

export interface RegimeProfile {
  regime: RegimeCode;
  bars: number;
  share: number;
  strategies: { strategyId: string; metrics: PerformanceMetrics }[];
  model: RegimeModelStats | null;
  suggestion: { text: string; requiresApproval: true } | null;
}

export function regimeProfiles(fs: FeatureSet, range: [number, number], trades: BacktestTrade[], ml: MLExperimentResult | null, Xtest: number[][] | null, cfg: QuantConfig): RegimeProfile[] {
  const counts = new Map<RegimeCode, number>();
  for (let t = range[0]; t < range[1]; t++) counts.set(fs.context.regime[t]!, (counts.get(fs.context.regime[t]!) ?? 0) + 1);
  const total = range[1] - range[0];
  return REGIMES.filter((r) => counts.get(r)).map((regime) => {
    const byStrategy = new Map<string, BacktestTrade[]>();
    for (const t of trades.filter((x) => x.regime === regime)) {
      const g = byStrategy.get(t.strategyId);
      if (g) g.push(t);
      else byStrategy.set(t.strategyId, [t]);
    }
    const strategies = [...byStrategy.entries()].map(([strategyId, ts]) => ({ strategyId, metrics: performance(ts, cfg.minTrades, 5, 200) }));
    let model: RegimeModelStats | null = null;
    if (ml?.model && Xtest) {
      const idx = ml.testRows.map((row, i) => [row, i] as const).filter(([row]) => fs.context.regime[row] === regime).map(([, i]) => i);
      let correct = 0;
      let fp = 0;
      let tn = 0;
      for (const i of idx) {
        const pred = ml.testProba[i]! >= 0.5 ? 1 : 0;
        if (pred === ml.testY[i]) correct++;
        if (ml.testY[i] === 0) pred === 1 ? fp++ : tn++;
      }
      const sufficient = idx.length >= 50;
      const perm = sufficient ? permutationImportance(ml, idx.map((i) => Xtest[i]!), idx.map((i) => ml.testY[i]!), 2, 23) : [];
      model = {
        n: idx.length,
        accuracy: idx.length ? correct / idx.length : null,
        accuracyCI95: wilson(correct, idx.length),
        errorRate: idx.length ? 1 - correct / idx.length : null,
        falsePositiveRate: fp + tn ? fp / (fp + tn) : null,
        topFeatures: perm
          .map((v, j) => ({ feature: ml.features[j]!, importance: v ?? 0 }))
          .sort((a, b) => b.importance - a.importance)
          .slice(0, 3),
        sufficient,
      };
    }
    const best = strategies.filter((s) => s.metrics.sufficientSample && (s.metrics.expectancyCI95?.[0] ?? -1) > 0).sort((a, b) => (b.metrics.expectancy ?? 0) - (a.metrics.expectancy ?? 0))[0];
    return {
      regime,
      bars: counts.get(regime)!,
      share: counts.get(regime)! / total,
      strategies,
      model,
      suggestion: best ? { text: `${best.strategyId} showed positive expectancy with a 95% interval above zero in ${regime.toLowerCase()} (n=${best.metrics.trades}). Research suggestion only — validate out of sample and approve before any production use.`, requiresApproval: true } : null,
    };
  });
}
