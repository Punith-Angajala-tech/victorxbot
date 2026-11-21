import type { SampleAdequacy } from "./types";

export interface ProbabilityBin {
  lower: number;
  upper: number;
  count: number;
  meanPredicted: number | null;
  observedRate: number | null;
}

export interface CalibrationMetrics {
  n: number;
  brierScore: number;
  logLoss: number;
  expectedCalibrationError: number;
  bins: ProbabilityBin[];
}

/** Wilson score interval, independently implemented for a measured proportion. */
export function wilsonInterval(successes: number, observations: number, confidenceLevel = 0.95): [number, number] | null {
  if (!Number.isInteger(successes) || !Number.isInteger(observations) || observations <= 0 || successes < 0 || successes > observations || confidenceLevel <= 0 || confidenceLevel >= 1) return null;
  const zByConfidence: Record<string, number> = { "0.9": 1.6448536269514722, "0.95": 1.959963984540054, "0.99": 2.5758293035489004 };
  const z = zByConfidence[String(confidenceLevel)];
  if (z === undefined) return null;
  const p = successes / observations;
  const z2 = z * z;
  const denominator = 1 + z2 / observations;
  const center = (p + z2 / (2 * observations)) / denominator;
  const radius = (z * Math.sqrt((p * (1 - p)) / observations + z2 / (4 * observations * observations))) / denominator;
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

export function assessSampleAdequacy(input: {
  successes: number | null;
  observations: number;
  minimumObservations: number;
  maximumIntervalWidth: number;
  confidenceLevel: number;
}): SampleAdequacy {
  const { successes, observations, minimumObservations, maximumIntervalWidth, confidenceLevel } = input;
  if (!Number.isInteger(observations) || observations < 0 || (successes !== null && (!Number.isInteger(successes) || successes < 0 || successes > observations))) {
    return { observations: 0, qualifyingOutcomes: null, estimate: null, confidenceLevel, interval: null, intervalWidth: null, adequate: false, status: "UNAVAILABLE", rationale: "Outcome counts are invalid or were not supplied." };
  }
  if (successes === null || observations === 0) {
    return { observations, qualifyingOutcomes: successes, estimate: null, confidenceLevel, interval: null, intervalWidth: null, adequate: false, status: "INSUFFICIENT", rationale: "No independently observed labeled outcomes are attached to this signal; no outcome rate or confidence interval is available." };
  }
  const interval = wilsonInterval(successes, observations, confidenceLevel);
  if (!interval) return { observations, qualifyingOutcomes: successes, estimate: successes / observations, confidenceLevel, interval: null, intervalWidth: null, adequate: false, status: "UNAVAILABLE", rationale: "Requested confidence level is not supported by the reference calculation." };
  const intervalWidth = interval[1] - interval[0];
  const adequate = observations >= minimumObservations && intervalWidth <= maximumIntervalWidth;
  return {
    observations,
    qualifyingOutcomes: successes,
    estimate: successes / observations,
    confidenceLevel,
    interval,
    intervalWidth,
    adequate,
    status: adequate ? "ADEQUATE" : "INSUFFICIENT",
    rationale: adequate
      ? `${observations} outcomes meet the configured minimum and interval-width rule; this does not establish future performance.`
      : `${observations} outcomes and ${(intervalWidth * 100).toFixed(1)} percentage-point interval width do not meet the configured minimum (${minimumObservations}) and width limit (${(maximumIntervalWidth * 100).toFixed(0)} points).`,
  };
}

function deterministicRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function quantile(sorted: readonly number[], p: number): number | null {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * p;
  const lo = Math.floor(position);
  const hi = Math.ceil(position);
  const lower = sorted[lo];
  const upper = sorted[hi];
  return lower === undefined || upper === undefined ? null : lower + (upper - lower) * (position - lo);
}

/** Seeded percentile bootstrap; returns null rather than manufacturing an interval for n < 2. */
export function bootstrapMeanInterval(values: readonly number[], iterations = 1000, seed = 1): [number, number] | null {
  if (values.length < 2 || !values.every(Number.isFinite) || !Number.isInteger(iterations) || iterations < 1) return null;
  const random = deterministicRandom(seed);
  const means: number[] = [];
  for (let draw = 0; draw < iterations; draw++) {
    let total = 0;
    for (let i = 0; i < values.length; i++) {
      const sampled = values[Math.floor(random() * values.length)];
      if (sampled === undefined) return null;
      total += sampled;
    }
    means.push(total / values.length);
  }
  means.sort((a, b) => a - b);
  const lower = quantile(means, 0.025);
  const upper = quantile(means, 0.975);
  return lower === null || upper === null ? null : [lower, upper];
}

/** Family-wise Bonferroni or Benjamini-Hochberg adjusted p-values. */
export function adjustPValues(pValues: readonly number[], method: "bonferroni" | "benjamini-hochberg"): number[] {
  if (!pValues.every((p) => Number.isFinite(p) && p >= 0 && p <= 1)) throw new Error("P-values must be finite and between 0 and 1");
  const n = pValues.length;
  if (method === "bonferroni") return pValues.map((p) => Math.min(1, p * n));
  const ordered = pValues.map((p, index) => ({ p, index })).sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(n).fill(1);
  let running = 1;
  for (let rank = n; rank >= 1; rank--) {
    const row = ordered[rank - 1];
    if (!row) continue;
    running = Math.min(running, (row.p * n) / rank);
    adjusted[row.index] = Math.min(1, running);
  }
  return adjusted;
}

/** Reliability metrics for a genuinely probabilistic classifier; no fitting occurs here. */
export function evaluateCalibration(outcomes: readonly number[], probabilities: readonly number[], binCount = 10): CalibrationMetrics {
  if (outcomes.length !== probabilities.length || outcomes.length === 0) throw new Error("Calibration requires matching non-empty outcome and probability arrays");
  if (!Number.isInteger(binCount) || binCount < 1) throw new Error("Calibration bin count must be a positive integer");
  if (!outcomes.every((outcome) => outcome === 0 || outcome === 1)) throw new Error("Calibration outcomes must be binary 0/1 labels");
  if (!probabilities.every((probability) => Number.isFinite(probability) && probability >= 0 && probability <= 1)) throw new Error("Predicted probabilities must be finite and within [0, 1]");
  const bins: ProbabilityBin[] = [];
  let brier = 0;
  let logLoss = 0;
  for (let index = 0; index < outcomes.length; index++) {
    const outcome = outcomes[index];
    const probability = probabilities[index];
    if (outcome === undefined || probability === undefined) throw new Error("Calibration input indexing failed");
    brier += (probability - outcome) ** 2;
    const clipped = Math.min(1 - 1e-15, Math.max(1e-15, probability));
    logLoss -= outcome === 1 ? Math.log(clipped) : Math.log(1 - clipped);
  }
  let expectedCalibrationError = 0;
  for (let bin = 0; bin < binCount; bin++) {
    const lower = bin / binCount;
    const upper = (bin + 1) / binCount;
    const rows = probabilities.map((probability, index) => ({ probability, outcome: outcomes[index] })).filter((row) => row.probability >= lower && (bin === binCount - 1 ? row.probability <= upper : row.probability < upper));
    const meanPredicted = rows.length ? rows.reduce((sum, row) => sum + row.probability, 0) / rows.length : null;
    const observedRate = rows.length ? rows.reduce((sum, row) => sum + (row.outcome ?? 0), 0) / rows.length : null;
    if (meanPredicted !== null && observedRate !== null) expectedCalibrationError += (rows.length / outcomes.length) * Math.abs(meanPredicted - observedRate);
    bins.push({ lower, upper, count: rows.length, meanPredicted, observedRate });
  }
  return { n: outcomes.length, brierScore: brier / outcomes.length, logLoss: logLoss / outcomes.length, expectedCalibrationError, bins };
}