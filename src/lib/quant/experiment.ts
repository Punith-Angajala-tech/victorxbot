import type { Candle } from "../market/types";
import { backtest, breakdown, drawdowns, performance, type BacktestTrade, type PerformanceMetrics } from "./backtest";
import { DEFAULT_QUANT_CONFIG, QUANT_VERSION, type QuantConfig } from "./config";
import { validateDataset, type DatasetQuality, type QuantDataset } from "./datasets";
import { ensembleResearch, type EnsembleResult } from "./ensemble";
import { explainModel, type Explanation } from "./explain";
import { computeFeatures, FEATURE_VERSION, redundantPairs, type FeatureDefinition, type FeatureSet } from "./features";
import { chronologicalSplit, forwardReturns, walkForwardFolds, type Range } from "./labels";
import { finite, hashString } from "./math";
import type { ClassificationMetrics } from "./ml/metrics";
import type { Hyper } from "./ml/models";
import { buildMatrix, standardise, trainAndEvaluate, type FoldResult, type MLExperimentResult, type Standardiser } from "./ml/service";
import { discoverPatterns, type PatternStats } from "./patterns";
import { regimeProfiles, type RegimeProfile } from "./regime";
import type { PromotionCheck, RegistryEntry } from "./registry";
import { blockMatrix, probabilityOfBacktestOverfitting, psi, sharpe, strategyRobustness, variantTrades, type StrategyRobustness } from "./robustness";
import { adfTest, autocorrelation, conditionalProbability, correlationMatrix, describe, histogram, jarqueBera, kpssTest, ljungBox, outliers, partialAutocorrelation, volatilityClustering, type ConditionalProbability, type CorrelationMatrix, type Descriptive, type Histogram, type TestResult } from "./stats";
import { STRATEGIES, strategySignals, type StrategyDefinition } from "./strategies";
import { directionalLabels } from "./labels";

/**
 * ResearchExperimentService — runs the full research pipeline on one dataset and returns a
 * JSON-serialisable record. Same dataset + configuration → same experiment id and results.
 */

export type ExperimentStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface ExperimentInput {
  strategyIds: string[];
  config: QuantConfig;
}

export interface StrategyResult {
  id: string;
  name: string;
  family: string;
  definition: Omit<StrategyDefinition, "signal">;
  preTest: PerformanceMetrics;
  test: PerformanceMetrics;
  folds: { index: number; range: Range; metrics: PerformanceMetrics }[];
  bySession: { key: string; metrics: PerformanceMetrics }[];
  byRegime: { key: string; metrics: PerformanceMetrics }[];
  byPeriod: { key: string; metrics: PerformanceMetrics }[];
  curve: { time: number; equity: number; drawdown: number }[];
}

export interface StatisticsReport {
  scope: string;
  returns: Descriptive;
  returnHistogram: Histogram;
  tests: TestResult[];
  acf: number[];
  pacf: number[];
  acfBand: number;
  correlation: CorrelationMatrix;
  conditional: ConditionalProbability[];
  outlierCount: number;
  rollingVolatility: { time: number; value: number }[];
}

export interface SerializableML {
  modelId: string;
  modelType: string;
  modelLabel: string;
  available: boolean;
  unavailableReason: string | null;
  features: string[];
  featureSchemaHash: string;
  label: MLExperimentResult["label"];
  hyperparameters: Hyper;
  grid: { params: Hyper; validation: ClassificationMetrics }[];
  train: ClassificationMetrics | null;
  validation: ClassificationMetrics | null;
  test: ClassificationMetrics | null;
  folds: FoldResult[];
  samples: MLExperimentResult["samples"];
  testEvaluations: number;
  reproducible: boolean | null;
  coefficients: number[] | null;
}

export interface ExperimentRecord {
  id: string;
  status: ExperimentStatus;
  createdAt: number;
  finishedAt: number | null;
  error: string | null;
  versions: { quant: string; features: string; model: string };
  dataset: { id: string; label: string; source: string; provenance: QuantDataset["provenance"]; timeframe: string; bars: number; first: number | null; last: number | null; note: string; quality: DatasetQuality };
  config: QuantConfig;
  strategyIds: string[];
  periods: { indices: { train: Range; validation: Range; test: Range; preTest: Range }; times: { train: [number, number]; validation: [number, number]; test: [number, number] }; embargo: number; horizon: number };
  features: { definitions: FeatureDefinition[]; available: string[]; unavailable: { id: string; reason: string }[]; missing: Record<string, number>; redundant: { a: string; b: string; r: number }[]; selected: string[]; schemaHash: string; causality: { ok: boolean; checkedRows: number; mismatches: string[] } };
  statistics: StatisticsReport;
  patterns: PatternStats[];
  strategies: StrategyResult[];
  ml: SerializableML;
  explanation: Explanation | null;
  regimes: RegimeProfile[];
  ensemble: EnsembleResult;
  robustness: { strategies: StrategyRobustness[]; pbo: number | null; pboSplits: number; variants: number; model: { foldBalancedAccuracyStd: number | null; validationToTestDrop: number | null; drift: { feature: string; psi: number | null }[] } };
  promotion: PromotionCheck[];
  candidate: Omit<RegistryEntry, "version" | "status" | "checksum" | "approval"> | null;
}

export type ProgressFn = (stage: string, progress: number) => void;

export function experimentId(ds: QuantDataset, input: ExperimentInput): string {
  return `exp-${hashString(`${ds.hash}|${ds.timeframe}|${JSON.stringify(input.config)}|${input.strategyIds.join(",")}|${QUANT_VERSION}|${FEATURE_VERSION}`)}`;
}

const times = (fs: FeatureSet, r: Range): [number, number] => [fs.context.time[r[0]] ?? 0, fs.context.time[Math.max(r[0], r[1] - 1)] ?? 0];

function downsample<T>(xs: T[], max: number): T[] {
  if (xs.length <= max) return xs;
  const step = xs.length / max;
  return Array.from({ length: max }, (_, i) => xs[Math.floor(i * step)]!).concat([xs.at(-1)!]);
}

/** Features computed on a prefix must equal the same rows of the full computation (no look-ahead). */
export function causalityCheck(ds: QuantDataset, full: FeatureSet, prefixLen: number): { ok: boolean; checkedRows: number; mismatches: string[] } {
  const pre = computeFeatures({ ...ds, candles: ds.candles.slice(0, prefixLen) });
  const mismatches: string[] = [];
  for (const id of pre.available) {
    const a = pre.columns[id]!;
    const b = full.columns[id]!;
    for (let t = 0; t < prefixLen; t++) {
      const x = a[t];
      const y = b[t];
      if (!(x === y || (x != null && y != null && Math.abs(x - y) < 1e-9))) {
        mismatches.push(`${id}@${t}`);
        break;
      }
    }
  }
  return { ok: mismatches.length === 0, checkedRows: prefixLen, mismatches };
}

/** Default model inputs: all available non-tick features minus the second member of each redundant pair. */
export function selectFeatures(fs: FeatureSet, redundant: { a: string; b: string }[]): string[] {
  const drop = new Set(redundant.map((r) => r.b));
  return fs.available.filter((id) => !drop.has(id) && !id.startsWith("tick_"));
}

export function runExperiment(raw: QuantDataset, input: ExperimentInput, onProgress: ProgressFn = () => {}, nowMs = Date.now()): ExperimentRecord {
  const cfg = input.config;
  const id = experimentId(raw, input);
  onProgress("Validating data", 0.03);
  const { dataset: ds, quality } = validateDataset(raw);
  const candles: Candle[] = ds.candles;
  const n = candles.length;
  if (n < 600) throw new Error(`Dataset has ${n} bars — at least 600 are needed for chronological train/validation/test splits`);

  onProgress("Engineering features", 0.1);
  const fs = computeFeatures(ds, { nowMs });
  const h = cfg.label.horizon;
  const split = chronologicalSplit(n, cfg.split, h, cfg.embargoBars);
  const preTest: Range = [0, split.validation[1]];
  const causality = causalityCheck(ds, fs, Math.min(n, split.test[0]));
  const redundant = redundantPairs(fs, fs.available, split.train[0], split.train[1]);
  const selected = selectFeatures(fs, redundant);

  onProgress("Statistical research", 0.2);
  const lr = finite(fs.columns["logret_1"]!.slice(preTest[0] + 1, preTest[1]));
  const logPrice = fs.context.close.slice(preTest[0], preTest[1]).map(Math.log);
  const fwd = forwardReturns(fs.context.close, h);
  const statCols: Record<string, (number | null)[]> = {};
  for (const f of ["ret_1", "ema21_dist", "rsi_14", "macd_hist", "adx", "vol_pctile", "range_atr", "vwap_dist", "roc_10", "swing_high_dist", "trend_persist"]) if (fs.columns[f]) statCols[f] = fs.columns[f]!.slice(preTest[0], preTest[1]);
  statCols[`fwd_ret_${h}`] = fwd.slice(preTest[0], preTest[1]);
  const fwdUp = fwd.map((v) => (v === null ? null : v > 0));
  const col = (f: string) => fs.columns[f] ?? [];
  const inPre = <T,>(xs: T[]) => xs.map((v, i) => (i >= preTest[0] && i < preTest[1] ? v : null));
  const statistics: StatisticsReport = {
    scope: "Pre-test period only (train + validation); the test period is untouched.",
    returns: describe(lr),
    returnHistogram: histogram(lr, 40),
    tests: [adfTest(logPrice), kpssTest(logPrice), adfTest(lr), kpssTest(lr), jarqueBera(lr), ljungBox(lr, 10), volatilityClustering(lr, 10)].map((t, i) => ({ ...t, name: `${t.name} — ${i < 2 ? "log price" : "log returns"}` })),
    acf: autocorrelation(lr, 20),
    pacf: partialAutocorrelation(lr, 20),
    acfBand: 1.96 / Math.sqrt(Math.max(1, lr.length)),
    correlation: correlationMatrix(statCols),
    conditional: [
      conditionalProbability(inPre(col("ema_cross").map((v) => (v === null ? null : v > 0))), inPre(fwdUp), { condition: "EMA9 > EMA21", event: `${h}-bar return > 0` }),
      conditionalProbability(inPre(col("rsi_14").map((v) => (v === null ? null : v >= 0.7))), inPre(fwdUp), { condition: "RSI ≥ 70", event: `${h}-bar return > 0` }),
      conditionalProbability(inPre(col("rsi_14").map((v) => (v === null ? null : v <= 0.3))), inPre(fwdUp), { condition: "RSI ≤ 30", event: `${h}-bar return > 0` }),
      conditionalProbability(inPre(col("struct_trend").map((v) => (v === null ? null : v > 0))), inPre(fwdUp), { condition: "Bullish structure", event: `${h}-bar return > 0` }),
      conditionalProbability(inPre(col("sess_primary").map((v) => (v === null ? null : v === 1))), inPre(fwdUp), { condition: "19:00–22:00 IST", event: `${h}-bar return > 0` }),
    ],
    outlierCount: outliers(lr).indices.length,
    rollingVolatility: downsample(
      fs.columns["std_20"]!.map((v, i) => ({ time: fs.context.time[i]!, value: v })).filter((p): p is { time: number; value: number } => p.value !== null),
      300,
    ),
  };

  onProgress("Pattern discovery", 0.3);
  const patterns = discoverPatterns(fs, candles, ds.timeframe, h, preTest, cfg.minTrades);

  onProgress("Strategy research & backtests", 0.4);
  const strategies = STRATEGIES.filter((s) => input.strategyIds.includes(s.id));
  const run = (s: StrategyDefinition, r: Range, params = s.params) => backtest({ strategyId: s.id, candles, signals: strategySignals(fs, s, params), atr: fs.context.atr, exits: { ...s.exits, maxHold: Math.min(s.exits.maxHold, cfg.backtest.maxHoldBars) }, costs: cfg.costs, range: r, regime: fs.context.regime, session: fs.context.session });
  const wfFolds = walkForwardFolds(preTest[1], cfg.walkForward.folds, cfg.walkForward.mode, h, cfg.embargoBars);
  const allTrades: BacktestTrade[] = [];
  const strategyResults: StrategyResult[] = strategies.map((s) => {
    const pre = run(s, preTest);
    const test = run(s, split.test);
    allTrades.push(...pre);
    const both = [...pre, ...test];
    const dd = drawdowns(both.map((t) => t.netReturn));
    const third = Math.floor((preTest[1] - preTest[0]) / 3);
    const { signal: _signal, ...definition } = s;
    return {
      id: s.id,
      name: s.name,
      family: s.family,
      definition,
      preTest: performance(pre, cfg.minTrades, 7, cfg.robustness.bootstrap),
      test: performance(test, cfg.minTrades, 8, cfg.robustness.bootstrap),
      folds: wfFolds.map((f) => ({ index: f.index, range: f.validation, metrics: performance(run(s, f.validation), cfg.minTrades, 9 + f.index, 200) })),
      bySession: breakdown(pre, (t) => t.session, cfg.minTrades),
      byRegime: breakdown(pre, (t) => t.regime, cfg.minTrades),
      byPeriod: breakdown(pre, (t) => (t.signalIndex < third ? "Early" : t.signalIndex < 2 * third ? "Middle" : "Late"), cfg.minTrades),
      curve: downsample(both.map((t, i) => ({ time: t.time, equity: dd.equity[i]!, drawdown: dd.curve[i]! })), 300),
    };
  });

  onProgress("Machine-learning experiment", 0.55);
  const ml = trainAndEvaluate(fs, selected, cfg, nowMs);
  let reproducible: boolean | null = null;
  if (ml.model) {
    const again = trainAndEvaluate(fs, selected, cfg, nowMs);
    reproducible = JSON.stringify(again.test) === JSON.stringify(ml.test);
  }
  const labels = directionalLabels(fs.context.close, fs.context.atr, h, cfg.label.neutralAtr);
  const teM = ml.standardiser ? buildMatrix(fs, selected, labels, split.test) : null;
  const Xte = teM && ml.standardiser ? standardise(teM.X, ml.standardiser) : null;
  const trM = ml.standardiser ? buildMatrix(fs, selected, labels, split.train) : null;
  const explanation = ml.model && Xte ? explainModel(ml, Xte, ml.testY) : null;

  onProgress("Regime research", 0.68);
  const regimes = regimeProfiles(fs, preTest, allTrades, ml.model ? ml : null, Xte, cfg);

  onProgress("Ensemble research", 0.76);
  const ensemble = ensembleResearch({ fs, candles, timeframe: ds.timeframe, range: split.test, horizon: h, ml: ml.model ? ml : null });

  onProgress("Robustness & overfitting checks", 0.86);
  const variants: BacktestTrade[][] = [];
  const variantSharpes: number[] = [];
  for (const s of strategies) {
    const sets = [s.params, ...Object.keys(s.params).flatMap((k) => [0.8, 1.2].map((f) => ({ ...s.params, [k]: s.params[k]! * f })))];
    for (const p of sets) {
      const t = variantTrades(fs, candles, s, p, cfg, preTest);
      variants.push(t);
      const sr = sharpe(t.map((x) => x.netReturn));
      if (sr !== null) variantSharpes.push(sr);
    }
  }
  const trials = Math.max(1, variants.length);
  const robustStrategies = strategies.map((s) => strategyRobustness(fs, candles, s, cfg, preTest, variantSharpes, trials));
  const pbo = probabilityOfBacktestOverfitting(blockMatrix(variants, preTest, cfg.robustness.pboBlocks));
  const foldBA = ml.folds.map((f) => f.metrics.balancedAccuracy).filter((v): v is number => v !== null);
  const fMean = foldBA.length ? foldBA.reduce((a, b) => a + b, 0) / foldBA.length : null;
  const foldStd = fMean !== null && foldBA.length > 1 ? Math.sqrt(foldBA.reduce((s, v) => s + (v - fMean) ** 2, 0) / (foldBA.length - 1)) : null;
  const vaBA = ml.validation?.balancedAccuracy ?? null;
  const teBA = ml.test?.balancedAccuracy ?? null;
  const drop = vaBA !== null && teBA !== null ? vaBA - teBA : null;
  const drift =
    trM && teM
      ? (explanation?.importances.slice(0, 5) ?? []).map((imp) => {
          const j = selected.indexOf(imp.feature);
          return { feature: imp.feature, psi: psi(trM.X.map((r) => r[j]!), teM.X.map((r) => r[j]!)) };
        })
      : [];

  onProgress("Validation & report", 0.95);
  const P = cfg.promotion;
  const aucLow = ml.test?.auc != null ? ml.test.auc - 1.96 * Math.sqrt((ml.test.auc * (1 - ml.test.auc)) / Math.max(1, Math.min(ml.test.positives, ml.test.n - ml.test.positives))) : null;
  const promotion: PromotionCheck[] = [
    { id: "provenance", label: "Valid data provenance", ok: ds.provenance === "historical" || ds.provenance === "live", detail: ds.provenance === "simulated" ? "Simulated data cannot be promoted" : `${ds.source} (${ds.provenance})` },
    { id: "reproducible", label: "Reproducible training", ok: reproducible === true, detail: reproducible === null ? "Model not trained" : reproducible ? "Retraining with the same seed reproduced identical test metrics" : "Retraining produced different results" },
    { id: "features-documented", label: "Documented features", ok: selected.every((f) => fs.definitions.some((d) => d.id === f)), detail: `${selected.length} features, schema ${ml.featureSchemaHash}` },
    { id: "chronological", label: "Chronological testing", ok: ml.testEvaluations === 1, detail: `Purge ${h} bars, embargo ${cfg.embargoBars} bars; test evaluated ${ml.testEvaluations}×` },
    { id: "samples", label: "Sufficient evaluation samples", ok: (ml.test?.n ?? 0) >= P.minTestSamples, detail: `${ml.test?.n ?? 0} test samples (need ${P.minTestSamples})` },
    { id: "oos-performance", label: "Acceptable out-of-sample performance", ok: (ml.test?.liftOverBaseline ?? -1) >= P.minLiftOverBaseline && aucLow !== null && aucLow > 0.5, detail: ml.test ? `Lift ${((ml.test.liftOverBaseline ?? 0) * 100).toFixed(1)} pts over baseline (need ${P.minLiftOverBaseline * 100}), AUC ${ml.test.auc?.toFixed(3) ?? "—"} (lower bound ${aucLow?.toFixed(3) ?? "—"}, need > 0.5)` : "No test metrics" },
    { id: "robustness", label: "Robustness checks", ok: foldStd !== null && foldStd <= 0.08 && (drop === null || drop <= 0.05), detail: `Fold balanced-accuracy std ${foldStd?.toFixed(3) ?? "—"} (max 0.08), validation→test drop ${drop?.toFixed(3) ?? "—"} (max 0.05)` },
    { id: "no-leakage", label: "No data leakage", ok: causality.ok, detail: causality.ok ? `Prefix recomputation matched all ${causality.checkedRows} rows; labels purged` : `Mismatch: ${causality.mismatches.slice(0, 3).join(", ")}` },
    { id: "approval", label: "Independent validation approval", ok: false, detail: "Awaiting approval in the registry" },
  ];
  const candidate =
    ml.model && ml.standardiser
      ? {
          modelId: ml.modelId,
          type: cfg.ml.model,
          label: ml.modelLabel,
          experimentId: id,
          datasetId: ds.id,
          datasetProvenance: ds.provenance,
          timeframe: ds.timeframe,
          features: selected,
          featureSchemaHash: ml.featureSchemaHash,
          labelDefinition: ml.label,
          periods: { train: times(fs, split.train), validation: times(fs, split.validation), test: times(fs, split.test) },
          hyperparameters: ml.hyperparameters,
          metrics: { validation: ml.validation, test: ml.test },
          checks: promotion,
          standardiser: ml.standardiser as Standardiser,
          artifact: ml.model.artifact,
          trainedAt: nowMs,
          registeredAt: nowMs,
        }
      : null;

  const serialML: SerializableML = {
    modelId: ml.modelId,
    modelType: ml.modelType,
    modelLabel: ml.modelLabel,
    available: ml.available && !!ml.model,
    unavailableReason: ml.unavailableReason,
    features: ml.features,
    featureSchemaHash: ml.featureSchemaHash,
    label: ml.label,
    hyperparameters: ml.hyperparameters,
    grid: ml.grid,
    train: ml.train,
    validation: ml.validation,
    test: ml.test,
    folds: ml.folds,
    samples: ml.samples,
    testEvaluations: ml.testEvaluations,
    reproducible,
    coefficients: ml.model?.coefficients ?? null,
  };

  onProgress("Completed", 1);
  return {
    id,
    status: "completed",
    createdAt: nowMs,
    finishedAt: nowMs,
    error: null,
    versions: { quant: QUANT_VERSION, features: FEATURE_VERSION, model: ml.version },
    dataset: { id: ds.id, label: ds.label, source: ds.source, provenance: ds.provenance, timeframe: ds.timeframe, bars: n, first: candles[0]?.time ?? null, last: candles.at(-1)?.time ?? null, note: ds.note, quality },
    config: cfg,
    strategyIds: input.strategyIds,
    periods: { indices: { train: split.train, validation: split.validation, test: split.test, preTest }, times: { train: times(fs, split.train), validation: times(fs, split.validation), test: times(fs, split.test) }, embargo: cfg.embargoBars, horizon: h },
    features: { definitions: fs.definitions, available: fs.available, unavailable: fs.unavailable, missing: fs.missing, redundant, selected, schemaHash: fs.schemaHash, causality },
    statistics,
    patterns,
    strategies: strategyResults,
    ml: serialML,
    explanation,
    regimes,
    ensemble,
    robustness: { strategies: robustStrategies, pbo: pbo.pbo, pboSplits: pbo.splits, variants: variants.length, model: { foldBalancedAccuracyStd: foldStd, validationToTestDrop: drop, drift } },
    promotion,
    candidate,
  };
}

export const defaultExperimentInput = (): ExperimentInput => ({ strategyIds: STRATEGIES.map((s) => s.id), config: DEFAULT_QUANT_CONFIG });
