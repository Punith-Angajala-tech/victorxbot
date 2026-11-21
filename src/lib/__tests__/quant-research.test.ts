import { describe, expect, it } from "vitest";
import fixture from "@/lib/quant/datasets/paxg-1m-2026-11-18_20.json";
import { backtest, costFraction, performance } from "@/lib/quant/backtest";
import { DEFAULT_QUANT_CONFIG } from "@/lib/quant/config";
import { fixtureRowsToCandles, makeDataset, simulatedDataset, validateDataset } from "@/lib/quant/datasets";
import { causalityCheck, experimentId, runExperiment, defaultExperimentInput } from "@/lib/quant/experiment";
import { computeFeatures, currentSchemaHash } from "@/lib/quant/features";
import { researchEvidence } from "@/lib/quant/integration";
import { assertNoOverlap, chronologicalSplit, directionalLabels, walkForwardFolds } from "@/lib/quant/labels";
import { mean, normalCdf, pearson, rng, spearman, std, wilson } from "@/lib/quant/math";
import { fitLogistic, rehydrate } from "@/lib/quant/ml/models";
import { auc } from "@/lib/quant/ml/metrics";
import { activate, decide, emptyRegistry, registerCandidate, rollback } from "@/lib/quant/registry";
import { probabilityOfBacktestOverfitting, psi } from "@/lib/quant/robustness";
import { adfTest, jarqueBera, ljungBox } from "@/lib/quant/stats";

const realCandles = fixtureRowsToCandles((fixture as { rows: number[][] }).rows);
const realDs = makeDataset({ label: "fixture", source: "Binance PAXG/USDT klines (stored)", provenance: "historical", timeframe: "1m", candles: realCandles, retrievedAt: 0, note: "" });
const normals = (n: number, seed: number) => {
  const r = rng(seed);
  return Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()));
};

describe("quant math & statistics", () => {
  it("basic moments and correlations match known values", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(std([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3); // sample std
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 10);
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 1000])).toBeCloseTo(1, 10);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    const w = wilson(50, 100)!;
    expect(w[0]).toBeCloseTo(0.4038, 3);
    expect(w[1]).toBeCloseTo(0.5962, 3);
  });

  it("tests behave on data with known properties", () => {
    const x = normals(2000, 3);
    expect(jarqueBera(x).rejectNull).toBe(false);
    expect(ljungBox(x).rejectNull).toBe(false);
    const ar = [0];
    for (let i = 1; i < 2000; i++) ar.push(0.6 * ar[i - 1]! + x[i]!);
    expect(ljungBox(ar).rejectNull).toBe(true);
    expect(adfTest(ar).rejectNull).toBe(true); // stationary AR(1)
    const walk = [0];
    for (let i = 1; i < 2000; i++) walk.push(walk[i - 1]! + x[i]!);
    expect(adfTest(walk).rejectNull).toBe(false); // unit root
  });

  it("AUC and PSI are correct at the extremes", () => {
    expect(auc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9])).toBe(1);
    expect(auc([0, 0, 1, 1], [0.9, 0.8, 0.2, 0.1])).toBe(0);
    const a = normals(1000, 1);
    expect(psi(a, a)!).toBeLessThan(0.01);
    expect(psi(a, a.map((v) => v + 3))!).toBeGreaterThan(0.25);
  });
});

describe("datasets & features", () => {
  it("reports gaps instead of filling them", () => {
    const gapped = makeDataset({ ...realDs, candles: [...realCandles.slice(0, 100), ...realCandles.slice(110, 300)] });
    const { dataset, quality } = validateDataset(gapped);
    expect(dataset.candles.length).toBe(290);
    expect(quality.gaps).toBeGreaterThanOrEqual(1);
  });

  it("features are causal: recomputing on a prefix gives identical values", () => {
    const fs = computeFeatures(realDs);
    const check = causalityCheck(realDs, fs, 2000);
    expect(check.ok).toBe(true);
    expect(check.mismatches).toEqual([]);
  });

  it("feature schema hash changes when the feature list changes", () => {
    expect(currentSchemaHash(["a", "b"])).not.toBe(currentSchemaHash(["a", "c"]));
  });
});

describe("chronological validation", () => {
  it("purges the label horizon and embargo between train, validation and test", () => {
    const s = chronologicalSplit(3000, { trainFrac: 0.6, valFrac: 0.2 }, 12, 12);
    expect(s.validation[0] - s.train[1]).toBeGreaterThanOrEqual(24);
    expect(s.test[0] - s.validation[1]).toBeGreaterThanOrEqual(24);
    expect(s.train[0]).toBe(0);
    expect(() => assertNoOverlap([0, 100], [105, 200], 12)).toThrow();
    expect(() => assertNoOverlap([0, 100], [112, 200], 12)).not.toThrow();
  });

  it("walk-forward folds always validate after their training window", () => {
    for (const mode of ["rolling", "expanding"] as const) {
      const folds = walkForwardFolds(2000, 4, mode, 12, 12);
      expect(folds.length).toBe(4);
      for (const f of folds) expect(f.validation[0] - f.train[1]).toBeGreaterThanOrEqual(12);
    }
  });

  it("labels never use bars beyond the horizon and the last horizon bars are unlabeled", () => {
    const close = realCandles.slice(0, 200).map((c) => c.close);
    const atr = close.map(() => 0.5);
    const y = directionalLabels(close, atr, 12, 0.2);
    expect(y.slice(-12).every((v) => v === null)).toBe(true);
    const changed = [...close];
    changed[199] = close[199]! * 2;
    expect(directionalLabels(changed, atr, 12, 0.2).slice(0, 187)).toEqual(y.slice(0, 187));
  });
});

describe("backtesting", () => {
  it("enters on the next bar open, pays costs on both sides and holds one position at a time", () => {
    const c = realCandles.slice(0, 400);
    const fs = computeFeatures(makeDataset({ ...realDs, candles: c }));
    const signals = c.map((_, i) => (i >= 100 && i % 3 === 0 ? 1 : 0)) as (0 | 1)[];
    const trades = backtest({ strategyId: "t", candles: c, signals, atr: fs.context.atr, exits: { stopAtr: 1, targetAtr: 1.5, maxHold: 10 }, costs: DEFAULT_QUANT_CONFIG.costs, range: [100, 399], regime: fs.context.regime, session: fs.context.session });
    expect(trades.length).toBeGreaterThan(0);
    for (const t of trades) expect(t.entry).toBe(c[t.entryIndex]!.open);
    for (const t of trades) expect(t.entryIndex).toBeGreaterThan(t.signalIndex);
    for (let i = 1; i < trades.length; i++) expect(trades[i]!.entryIndex).toBeGreaterThan(trades[i - 1]!.exitIndex);
    const t0 = trades[0]!;
    expect(t0.netReturn).toBeCloseTo(t0.grossReturn - costFraction(DEFAULT_QUANT_CONFIG.costs), 12);
  });

  it("flags small samples instead of reporting them as reliable", () => {
    const m = performance([], 30);
    expect(m.trades).toBe(0);
    expect(m.sufficientSample).toBe(false);
    expect(m.expectancy).toBeNull();
  });

  it("PBO is high for pure-noise variants", () => {
    const r = rng(5);
    const M = Array.from({ length: 10 }, () => Array.from({ length: 8 }, () => r() - 0.5));
    const { pbo } = probabilityOfBacktestOverfitting(M);
    expect(pbo).not.toBeNull();
    expect(pbo!).toBeGreaterThan(0.2);
  });
});

describe("models", () => {
  it("logistic regression is deterministic and rehydrates to identical predictions", () => {
    const r = rng(9);
    const X = Array.from({ length: 300 }, () => [r() * 2 - 1, r() * 2 - 1]);
    const y = X.map(([a, b]) => (a! + 0.5 * b! > 0 ? 1 : 0));
    const m1 = fitLogistic(X, y, { l2: 0.01, epochs: 200 });
    const m2 = fitLogistic(X, y, { l2: 0.01, epochs: 200 });
    expect(m1.artifact).toEqual(m2.artifact);
    const p = rehydrate("logistic", JSON.parse(JSON.stringify(m1.artifact)));
    expect(p(X[0]!)).toBe(m1.predictProba(X[0]!));
    expect(auc(y, X.map((x) => m1.predictProba(x)))!).toBeGreaterThan(0.95);
  });
});

describe("experiments, registry and integration", () => {
  const sim = simulatedDataset(7, 1500, "5m");
  const input = defaultExperimentInput();

  it("experiment ids are deterministic for the same dataset and config", () => {
    expect(experimentId(sim, input)).toBe(experimentId(simulatedDataset(7, 1500, "5m"), input));
    expect(experimentId(sim, input)).not.toBe(experimentId(sim, { ...input, config: { ...input.config, label: { ...input.config.label, horizon: 24 } } }));
  });

  const rec = runExperiment(sim, input, () => {}, Date.UTC(2026, 10, 25));

  it("evaluates the untouched test set exactly once and keeps periods in order", () => {
    expect(rec.ml.testEvaluations).toBeLessThanOrEqual(1);
    expect(rec.periods.indices.train[1]).toBeLessThan(rec.periods.indices.validation[0]);
    expect(rec.periods.indices.validation[1]).toBeLessThan(rec.periods.indices.test[0]);
    expect(rec.features.causality.ok).toBe(true);
  });

  it("models trained on simulated data are rejected even with approval", () => {
    expect(rec.candidate).not.toBeNull();
    let s = registerCandidate(emptyRegistry(), rec.candidate!, 1);
    s = decide(s, rec.candidate!.modelId, { by: "Victor", confirmed: true }, 2);
    expect(s.entries[0]!.status).toBe("rejected");
    expect(() => activate(s, rec.candidate!.modelId, 3)).toThrow();
  });

  it("only an approved model with every check passing becomes validated, and rollback restores the previous one", () => {
    const pass = { ...rec.candidate!, checks: rec.candidate!.checks.map((c) => ({ ...c, ok: c.id === "approval" ? null : true })) } as typeof rec.candidate & object;
    let s = registerCandidate(emptyRegistry(), { ...pass, modelId: "m1", experimentId: "e1" }, 1);
    s = registerCandidate(s, { ...pass, modelId: "m2", experimentId: "e2" }, 1);
    expect(decide(s, "m1", { by: "Victor", confirmed: false }, 2).entries[0]!.status).toBe("candidate");
    s = decide(s, "m1", { by: "Victor", confirmed: true }, 2);
    s = decide(s, "m2", { by: "Victor", confirmed: true }, 2);
    expect(s.entries.map((e) => e.status)).toEqual(["validated", "validated"]);
    s = activate(s, "m1", 3);
    s = activate(s, "m2", 4);
    expect(s.activeId).toBe("m2");
    s = rollback(s, 5);
    expect(s.activeId).toBe("m1");
    const tampered = { ...s, entries: s.entries.map((e) => (e.modelId === "m2" ? { ...e, artifact: { broken: true } } : e)) };
    expect(() => activate(tampered, "m2", 6)).toThrow(/checksum/);
  });

  it("research evidence never influences the decision and refuses unvalidated or stale models", () => {
    const pass = { ...rec.candidate!, modelId: "m1", experimentId: "e1", checks: rec.candidate!.checks.map((c) => ({ ...c, ok: true })) };
    let s = registerCandidate(emptyRegistry(), pass, 1);
    s = { ...s, activeId: "m1" }; // forced active while still a candidate
    const candles = sim.candles;
    const now = (candles[candles.length - 1]!.time + 300) * 1000;
    expect(researchEvidence(s, { "5m": candles }, now)!.status).toBe("rejected");
    s = decide(registerCandidate(emptyRegistry(), pass, 1), "m1", { by: "Victor", confirmed: true }, 2);
    s = activate(s, "m1", 3);
    const ok = researchEvidence(s, { "5m": candles }, now)!;
    expect(ok.influencesDecision).toBe(false);
    expect(ok.status).toBe("provided");
    const corrupt = { ...s, entries: s.entries.map((entry) => entry.modelId === "m1" ? { ...entry, artifact: { changed: true } } : entry) };
    const rejected = researchEvidence(corrupt, { "5m": candles }, now);
    expect(rejected?.status).toBe("rejected");
    expect(rejected?.reason).toMatch(/checksum mismatch/);
    expect(researchEvidence(s, { "5m": candles }, now + 3_600_000)!.status).toBe("rejected");
    const old = { ...s, entries: s.entries.map((e) => ({ ...e, trainedAt: now - 31 * 86_400_000 })) };
    expect(researchEvidence(old, { "5m": candles }, now)!.reason).toMatch(/older than 30 days/);
  });
});
