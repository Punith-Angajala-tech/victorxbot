export const VALIDATION_RULES_VERSION = "1.0.0";

export const VALIDATION_RULES = {
  numerical: {
    absoluteTolerance: 1e-9,
    relativeTolerance: 1e-9,
    epsilon: 1e-12,
  },
  statistics: {
    confidenceLevel: 0.95,
    minimumAdequateSample: 30,
    maximumIntervalWidth: 0.2,
    bootstrapIterations: 1000,
  },
  history: {
    maximumReports: 100,
  },
  rationale: {
    numerical: "Floating-point comparison uses a documented 1e-9 absolute or relative tolerance; values are compared before display rounding.",
    sample: "Thirty observations is a minimum descriptive convention, not a power guarantee or evidence of predictive value.",
    interval: "A 95% Wilson interval is reported for proportions; intervals do not establish future outcomes.",
    history: "Browser history stops accepting reports at the cap instead of silently replacing finalized records.",
  },
} as const;

export const REFERENCE_CALCULATION_VERSION = "independent-reference-v1";