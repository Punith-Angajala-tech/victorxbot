import { rng } from "./math";
import { auc } from "./ml/metrics";
import type { MLExperimentResult } from "./ml/service";

/**
 * ModelExplainabilityService. Importance is computed, never assumed: permutation importance
 * (drop in AUC when a feature is shuffled on the test rows), impurity importance from actual
 * splits, and exact per-prediction contributions for logistic regression. SHAP is not bundled.
 */

export interface FeatureImportance {
  feature: string;
  permutation: number | null;
  model: number | null;
}

export interface Explanation {
  method: string[];
  importances: FeatureImportance[];
  shapAvailable: false;
  shapNote: string;
  distinctions: { term: string; meaning: string }[];
  limitations: string[];
}

export function permutationImportance(r: MLExperimentResult, X: number[][], y: number[], repeats = 3, seed = 11): (number | null)[] {
  if (!r.model || !X.length) return r.features.map(() => null);
  const base = auc(y, X.map(r.model.predictProba));
  if (base === null) return r.features.map(() => null);
  const rand = rng(seed);
  return r.features.map((_, j) => {
    let drop = 0;
    for (let k = 0; k < repeats; k++) {
      const col = X.map((row) => row[j]!);
      for (let i = col.length - 1; i > 0; i--) {
        const s = Math.floor(rand() * (i + 1));
        [col[i], col[s]] = [col[s]!, col[i]!];
      }
      const Xp = X.map((row, i) => row.map((v, jj) => (jj === j ? col[i]! : v)));
      drop += base - (auc(y, Xp.map(r.model!.predictProba)) ?? base);
    }
    return drop / repeats;
  });
}

export function explainModel(r: MLExperimentResult, Xtest: number[][], ytest: number[]): Explanation {
  const perm = permutationImportance(r, Xtest, ytest);
  const imp = r.model?.importance ?? null;
  const importances = r.features.map((f, j) => ({ feature: f, permutation: perm[j] ?? null, model: imp ? (imp[j] ?? null) : null })).sort((a, b) => (b.permutation ?? -Infinity) - (a.permutation ?? -Infinity));
  return {
    method: ["Permutation importance: mean drop in test AUC over 3 shuffles of one feature", r.modelType === "logistic" ? "|standardised coefficient| (logistic)" : "Normalised impurity decrease from the fitted splits"],
    importances,
    shapAvailable: false,
    shapNote: "SHAP is not installed in this browser build, so per-prediction Shapley attributions are not computed. Logistic models show exact additive contributions instead.",
    distinctions: [
      { term: "Model probability", meaning: "The classifier's output P(up) for one row. Only meaningful if calibration on test data supports it." },
      { term: "Analytical score", meaning: "The four-layer engine's weighted evidence score (0–100). A rule-based score, not a probability." },
      { term: "Confidence interval", meaning: "Range that would contain the true value of a statistic in 95% of repeated samples." },
      { term: "Historical win rate", meaning: "Share of past simulated trades that closed positive, net of costs. Says nothing about the next trade on its own." },
    ],
    limitations: ["Permutation importance understates correlated features (shuffling one leaves its twin).", "Importance shows what the model used, not what drives the market."],
  };
}

/** Exact additive contributions for logistic regression: coef_j × standardised x_j. */
export function logisticContributions(r: MLExperimentResult, xStd: number[]): { feature: string; contribution: number }[] | null {
  if (!r.model?.coefficients) return null;
  return r.features.map((f, j) => ({ feature: f, contribution: r.model!.coefficients![j]! * xStd[j]! })).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
}
