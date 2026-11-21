import type { QuantConfig } from "../config";
import { currentSchemaHash, type FeatureSet } from "../features";
import { assertNoOverlap, chronologicalSplit, directionalLabels, labelDefinition, walkForwardFolds, type ChronoSplit, type LabelDefinition, type Range } from "../labels";
import { hashString } from "../math";
import { classificationMetrics, type ClassificationMetrics } from "./metrics";
import { MODEL_ADAPTERS, type Hyper, type ModelAdapter, type TrainedModel } from "./models";

/**
 * QuantMLResearchService — chronological train/validation/test with purge and embargo.
 * Hyperparameters are chosen on validation only; the test period is evaluated exactly once.
 */

export interface Matrix {
  rows: number[];
  X: number[][];
  y: number[];
}

export interface Standardiser {
  mean: number[];
  std: number[];
}

/** Labelled, non-neutral rows in [from, to) with every selected feature present. */
export function buildMatrix(fs: FeatureSet, features: string[], labels: (number | null)[], range: Range): Matrix {
  const rows: number[] = [];
  const X: number[][] = [];
  const y: number[] = [];
  for (let t = range[0]; t < range[1]; t++) {
    const l = labels[t];
    if (l === null || l === undefined || l === 0) continue;
    const x: number[] = [];
    let ok = true;
    for (const f of features) {
      const v = fs.columns[f]?.[t];
      if (v === null || v === undefined) {
        ok = false;
        break;
      }
      x.push(v);
    }
    if (!ok) continue;
    rows.push(t);
    X.push(x);
    y.push(l > 0 ? 1 : 0);
  }
  return { rows, X, y };
}

/** Fit standardisation on training rows only — never on validation or test. */
export function fitStandardiser(X: number[][]): Standardiser {
  const k = X[0]?.length ?? 0;
  const mean = new Array<number>(k).fill(0);
  const std = new Array<number>(k).fill(0);
  for (const r of X) for (let j = 0; j < k; j++) mean[j]! += r[j]! / X.length;
  for (const r of X) for (let j = 0; j < k; j++) std[j]! += (r[j]! - mean[j]!) ** 2 / Math.max(1, X.length - 1);
  return { mean, std: std.map((v) => Math.sqrt(v) || 1) };
}

export const standardise = (X: number[][], s: Standardiser) => X.map((r) => r.map((v, j) => (v - s.mean[j]!) / s.std[j]!));

export interface FoldResult {
  index: number;
  train: Range;
  validation: Range;
  trainSamples: number;
  validationSamples: number;
  metrics: ClassificationMetrics;
}

export interface MLExperimentResult {
  modelId: string;
  modelType: ModelAdapter["type"];
  modelLabel: string;
  version: string;
  available: boolean;
  unavailableReason: string | null;
  features: string[];
  featureSchemaHash: string;
  label: LabelDefinition;
  split: ChronoSplit;
  hyperparameters: Hyper;
  grid: { params: Hyper; validation: ClassificationMetrics }[];
  train: ClassificationMetrics | null;
  validation: ClassificationMetrics | null;
  test: ClassificationMetrics | null;
  folds: FoldResult[];
  samples: { train: number; validation: number; test: number; neutralExcluded: number; missingExcluded: number };
  testEvaluations: number;
  model: TrainedModel | null;
  standardiser: Standardiser | null;
  testRows: number[];
  testProba: number[];
  testY: number[];
  trainedAt: number;
}

const majority = (y: number[]): 0 | 1 => (y.reduce((a, b) => a + b, 0) * 2 >= y.length ? 1 : 0);

export function trainAndEvaluate(fs: FeatureSet, features: string[], cfg: QuantConfig, nowMs: number): MLExperimentResult {
  const adapter = MODEL_ADAPTERS[cfg.ml.model];
  const n = fs.context.close.length;
  const h = cfg.label.horizon;
  const labels = directionalLabels(fs.context.close, fs.context.atr, h, cfg.label.neutralAtr);
  const split = chronologicalSplit(n, cfg.split, h, cfg.embargoBars);
  assertNoOverlap(split.train, split.validation, h);
  assertNoOverlap(split.validation, split.test, h);
  const label = labelDefinition(h, cfg.label.neutralAtr);
  const featureSchemaHash = currentSchemaHash(features);
  const modelId = `mdl-${cfg.ml.model}-${hashString(`${fs.datasetId}|${featureSchemaHash}|${JSON.stringify(label)}|${JSON.stringify(split)}|${cfg.ml.seed}`)}`;
  const tr = buildMatrix(fs, features, labels, split.train);
  const va = buildMatrix(fs, features, labels, split.validation);
  const te = buildMatrix(fs, features, labels, split.test);
  const labelled = labels.filter((l) => l !== null).length;
  const neutral = labels.filter((l) => l === 0).length;
  const base: MLExperimentResult = {
    modelId,
    modelType: adapter.type,
    modelLabel: adapter.label,
    version: "1",
    available: adapter.available,
    unavailableReason: adapter.unavailableReason,
    features,
    featureSchemaHash,
    label,
    split,
    hyperparameters: {},
    grid: [],
    train: null,
    validation: null,
    test: null,
    folds: [],
    samples: { train: tr.y.length, validation: va.y.length, test: te.y.length, neutralExcluded: neutral, missingExcluded: Math.max(0, labelled - neutral - tr.y.length - va.y.length - te.y.length) },
    testEvaluations: 0,
    model: null,
    standardiser: null,
    testRows: [],
    testProba: [],
    testY: [],
    trainedAt: nowMs,
  };
  if (!adapter.available) return base;
  if (tr.y.length < cfg.minLabeledSamples || va.y.length < 30 || te.y.length < 30) return { ...base, unavailableReason: `Insufficient labelled samples (train ${tr.y.length}, validation ${va.y.length}, test ${te.y.length}; need ≥ ${cfg.minLabeledSamples} / 30 / 30)` };

  const st = fitStandardiser(tr.X);
  const Xtr = standardise(tr.X, st);
  const Xva = standardise(va.X, st);
  const maj = majority(tr.y);
  // Hyperparameter selection on validation only (small fixed grid to limit over-optimisation).
  const grid = adapter.grid.map((params) => {
    const m = adapter.fit(Xtr, tr.y, params, cfg.ml.seed);
    return { params, validation: classificationMetrics(va.y, Xva.map(m.predictProba), maj) };
  });
  const best = grid.reduce((a, b) => ((b.validation.logLoss ?? Infinity) < (a.validation.logLoss ?? Infinity) ? b : a));
  const model = adapter.fit(Xtr, tr.y, best.params, cfg.ml.seed);
  const Xte = standardise(te.X, st);
  const testProba = Xte.map(model.predictProba);

  // Walk-forward folds inside the pre-test period (test stays untouched).
  const folds: FoldResult[] = walkForwardFolds(split.test[0] - cfg.embargoBars, cfg.walkForward.folds, cfg.walkForward.mode, h, cfg.embargoBars).map((f) => {
    const a = buildMatrix(fs, features, labels, f.train);
    const b = buildMatrix(fs, features, labels, f.validation);
    if (a.y.length < 60 || b.y.length < 20) return { index: f.index, train: f.train, validation: f.validation, trainSamples: a.y.length, validationSamples: b.y.length, metrics: classificationMetrics([], [], 0) };
    const s = fitStandardiser(a.X);
    const m = adapter.fit(standardise(a.X, s), a.y, best.params, cfg.ml.seed);
    return { index: f.index, train: f.train, validation: f.validation, trainSamples: a.y.length, validationSamples: b.y.length, metrics: classificationMetrics(b.y, standardise(b.X, s).map(m.predictProba), majority(a.y)) };
  });

  return {
    ...base,
    hyperparameters: best.params,
    grid,
    train: classificationMetrics(tr.y, Xtr.map(model.predictProba), maj),
    validation: best.validation,
    test: classificationMetrics(te.y, testProba, maj),
    folds,
    testEvaluations: 1,
    model,
    standardiser: st,
    testRows: te.rows,
    testProba,
    testY: te.y,
  };
}

/** Probability of "up" for one feature row, or null when any input is missing. */
export function predictRow(r: MLExperimentResult, fs: FeatureSet, t: number): number | null {
  if (!r.model || !r.standardiser) return null;
  const x: number[] = [];
  for (const f of r.features) {
    const v = fs.columns[f]?.[t];
    if (v === null || v === undefined) return null;
    x.push(v);
  }
  return r.model.predictProba(x.map((v, j) => (v - r.standardiser!.mean[j]!) / r.standardiser!.std[j]!));
}
