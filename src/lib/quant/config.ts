/** Centralised research configuration. Every value is an experimental default, not a tuned optimum. */
export const QUANT_VERSION = "5.0.0";

export type ModelType = "logistic" | "tree" | "forest" | "gbm";
export type WindowMode = "rolling" | "expanding";

export interface QuantConfig {
  label: { horizon: number; neutralAtr: number };
  split: { trainFrac: number; valFrac: number; testFrac: number };
  /** Bars dropped after each boundary so overlapping labels cannot leak (≥ horizon). */
  embargoBars: number;
  walkForward: { mode: WindowMode; folds: number };
  costs: { spreadBps: number; slippageBps: number };
  backtest: { maxHoldBars: number };
  ml: { model: ModelType; seed: number };
  robustness: { bootstrap: number; monteCarlo: number; perturbation: number; pboBlocks: number };
  minTrades: number;
  minLabeledSamples: number;
  promotion: { minTestSamples: number; minLiftOverBaseline: number; maxPbo: number; minDeflatedSharpe: number; maxDegradation: number };
}

export const DEFAULT_QUANT_CONFIG: QuantConfig = {
  label: { horizon: 12, neutralAtr: 0.25 },
  split: { trainFrac: 0.6, valFrac: 0.2, testFrac: 0.2 },
  embargoBars: 12,
  walkForward: { mode: "rolling", folds: 4 },
  costs: { spreadBps: 1, slippageBps: 0.5 },
  backtest: { maxHoldBars: 24 },
  ml: { model: "logistic", seed: 42 },
  robustness: { bootstrap: 500, monteCarlo: 500, perturbation: 0.2, pboBlocks: 8 },
  minTrades: 30,
  minLabeledSamples: 200,
  promotion: { minTestSamples: 100, minLiftOverBaseline: 0.02, maxPbo: 0.5, minDeflatedSharpe: 0.95, maxDegradation: 0.5 },
};

export function withQuantConfig(patch: Partial<{ [K in keyof QuantConfig]: Partial<QuantConfig[K]> }>): QuantConfig {
  const out = { ...DEFAULT_QUANT_CONFIG } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    const base = (DEFAULT_QUANT_CONFIG as unknown as Record<string, unknown>)[k];
    out[k] = v !== null && typeof v === "object" && typeof base === "object" ? { ...(base as object), ...(v as object) } : v;
  }
  return out as unknown as QuantConfig;
}
