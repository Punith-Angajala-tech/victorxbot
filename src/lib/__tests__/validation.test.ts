import { describe, expect, it } from "vitest";
import { adx, anchoredVwap, atr, bollinger, ema, lastValue, macd, rsi } from "../analysis/indicators";
import { computeConfluence } from "../engine/ConfluenceEngine";
import { DEFAULT_CONFIG } from "../engine/config";
import type { LayerOutput } from "../engine/types";
import { buildReplayInput, DEFAULT_REPLAY, REPLAY_CONFIG } from "../engine/research/ResearchEvaluator";
import { generateSignal } from "../engine/SignalGenerationOrchestrator";
import type { Candle } from "../market/types";
import fixture from "../quant/datasets/paxg-1m-2026-11-18_20.json";
import { auditCandleSeries, validateCandleAggregation } from "../validation/market-integrity";
import { adxReference, atrReference, bollingerReference, emaReference, macdReference, rsiReference, rsiStateReference, vwapReference } from "../validation/reference";
import { VALIDATION_RULES, VALIDATION_RULES_VERSION } from "../validation/rules";
import { auditConfluence } from "../validation/score-audit";
import { adjustPValues, assessSampleAdequacy, bootstrapMeanInterval, evaluateCalibration, wilsonInterval } from "../validation/statistics";
import { createValidationReport } from "../validation/run";
import { createValidationStore, VALIDATION_STORAGE_KEY } from "../validation/store";

const bar = (time: number, open: number, high: number, low: number, close: number, volume = 1): Candle => ({ time, open, high, low, close, volume });
const rising = (count: number) => Array.from({ length: count }, (_, index) => bar(index * 60, 100 + index, 101 + index, 99 + index, 100.5 + index));

function layer(id: 1 | 2 | 3 | 4, direction: LayerOutput["direction"], strength = 1, evidenceId = `evidence-${id}`): LayerOutput {
  const valid = direction !== "UNAVAILABLE";
  return {
    id,
    name: `Layer ${id}`,
    direction,
    strength: valid ? strength : 0,
    bullWeight: direction === "BULLISH" ? strength : 0,
    bearWeight: direction === "BEARISH" ? strength : 0,
    totalWeight: valid ? 1 : 0,
    observations: valid ? [{ id: evidenceId, label: evidenceId, vote: direction === "BULLISH" ? "bullish" : direction === "BEARISH" ? "bearish" : "neutral", weight: 1, detail: "test evidence" }] : [],
    supporting: [],
    conflicting: [],
    dataQuality: valid ? 1 : 0,
    status: valid ? "VALID" : "UNAVAILABLE",
    statusReason: valid ? null : "unavailable in test fixture",
    summary: "Test fixture",
    method: "Test fixture",
    computedAt: 0,
    data: {},
  };
}

describe("independent mathematical references", () => {
  it("matches documented EMA, RSI and ATR seed conventions on known values", () => {
    expect(emaReference([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
    expect(rsiReference([10, 11, 12, 11, 12], 2)).toEqual([null, null, 100, 50, 75]);
    expect(rsiReference([5, 5, 5], 2)[2]).toBe(50);
    expect(rsiStateReference([10, 11, 12, 11, 12], 2)).toEqual({ averageGain: 0.75, averageLoss: 0.25 });
    const gapBars = [bar(0, 100, 101, 99, 100), bar(60, 105, 106, 104, 105)];
    expect(atrReference(gapBars, 2).at(-1)).toBe(4);
    expect(lastValue(atr(gapBars, 2))).toBe(4);
    expect(lastValue(ema([1, 2, 3, 4], 2))).toBe(3.5);
    expect(lastValue(rsi([10, 11, 12, 11, 12], 2))).toBe(75);
  });

  it("restarts indicator warm-up at missing observations instead of filling gaps", () => {
    expect(emaReference([1, 2, null, 4, 5], 2)).toEqual([null, 1.5, null, null, 4.5]);
    expect(emaReference([1, 2], 0)).toEqual([null, null]);
  });

  it("independently verifies DMI/ADX, VWAP, MACD and population Bollinger bands", () => {
    const bars = rising(60);
    const dmi = adxReference(bars, 14);
    expect(lastValue(dmi.adx)).toBeCloseTo(100, 8);
    expect(lastValue(dmi.plusDI)).toBeGreaterThan(0);
    expect(lastValue(dmi.minusDI)).toBe(0);
    expect(lastValue(adx(bars, 14).adx)).toBeCloseTo(lastValue(dmi.adx) ?? 0, 10);

    const vwapBars = [bar(0, 10, 12, 8, 10, 1), bar(60, 10, 22, 18, 20, 3)];
    expect(lastValue(vwapReference(vwapBars, 0))).toBe(17.5);
    expect(lastValue(anchoredVwap(vwapBars, 0))).toBe(17.5);

    const values = Array.from({ length: 80 }, (_, index) => index);
    const referenceMacd = macdReference(values);
    expect(lastValue(referenceMacd.line)).toBeCloseTo(7, 10);
    expect(lastValue(referenceMacd.signal)).toBeCloseTo(7, 10);
    expect(lastValue(referenceMacd.histogram)).toBeCloseTo(0, 10);
    expect(lastValue(macd(values).histogram)).toBeCloseTo(0, 10);

    const bb = bollingerReference(Array.from({ length: 20 }, (_, index) => index + 1), 20, 2);
    const primaryBb = bollinger(Array.from({ length: 20 }, (_, index) => index + 1), 20, 2);
    expect(lastValue(bb.middle)).toBe(10.5);
    expect(lastValue(bb.upper)).toBeCloseTo(lastValue(primaryBb.upper) ?? 0, 10);
    expect(lastValue(bb.lower)).toBeCloseTo(lastValue(primaryBb.lower) ?? 0, 10);
  });
});

describe("independent market integrity", () => {
  it("rejects malformed OHLC, duplicate and out-of-order timestamps and reports gaps", () => {
    const rows = [bar(0, 10, 11, 9, 10), bar(120, 10, 11, 9, 10), bar(120, 10, 11, 9, 10), bar(60, 10, 11, 9, 10), bar(180, 10, 8, 9, 10)];
    const audit = auditCandleSeries({ candles: rows, timeframe: "1m", source: "test fixture", provenance: "sample", intervalSec: 60, marketTradesContinuously: true });
    expect(audit.invalid).toBe(1);
    expect(audit.duplicates).toBe(1);
    expect(audit.outOfOrder).toBe(1);
    expect(audit.missing).toBeGreaterThanOrEqual(1);
    expect(audit.status).toBe("FAIL");
  });

  it("rebuilds complete 5m OHLCV buckets and flags a changed close", () => {
    const source = Array.from({ length: 5 }, (_, index) => bar(index * 60, 10 + index, 12 + index, 8 + index, 11 + index, 2));
    const aggregate = [bar(0, 10, 16, 8, 15, 10)];
    const firstAggregate = aggregate[0];
    if (!firstAggregate) throw new Error("Expected test aggregation fixture");
    const valid = validateCandleAggregation({ source, aggregated: aggregate, timeframe: "5m", intervalSec: 300, absoluteTolerance: 1e-9, relativeTolerance: 1e-9 });
    expect(valid.status).toBe("PASS");
    expect(valid.compared).toBe(1);
    const changed = validateCandleAggregation({ source, aggregated: [{ ...firstAggregate, close: 14 }], timeframe: "5m", intervalSec: 300, absoluteTolerance: 1e-9, relativeTolerance: 1e-9 });
    expect(changed.status).toBe("FAIL");
    expect(changed.mismatches).toBe(1);
  });
});

describe("sample, calibration and research-statistic safeguards", () => {
  it("uses a Wilson interval and refuses to call a small sample adequate", () => {
    const ci = wilsonInterval(50, 100, 0.95);
    expect(ci?.[0]).toBeCloseTo(0.4038, 3);
    expect(ci?.[1]).toBeCloseTo(0.5962, 3);
    expect(assessSampleAdequacy({ successes: 50, observations: 100, minimumObservations: 30, maximumIntervalWidth: 0.2, confidenceLevel: 0.95 }).status).toBe("ADEQUATE");
    expect(assessSampleAdequacy({ successes: 4, observations: 5, minimumObservations: 30, maximumIntervalWidth: 0.2, confidenceLevel: 0.95 }).status).toBe("INSUFFICIENT");
    expect(assessSampleAdequacy({ successes: null, observations: 0, minimumObservations: 30, maximumIntervalWidth: 0.2, confidenceLevel: 0.95 }).interval).toBeNull();
  });

  it("makes bootstrap intervals reproducible and adjusts multiple tests", () => {
    const first = bootstrapMeanInterval([1, 2, 3, 4], 250, 9);
    expect(first).toEqual(bootstrapMeanInterval([1, 2, 3, 4], 250, 9));
    expect(first?.[0]).toBeLessThanOrEqual(2.5);
    expect(first?.[1]).toBeGreaterThanOrEqual(2.5);
    expect(adjustPValues([0.01, 0.04, 0.2], "bonferroni")).toEqual([0.03, 0.12, 0.6000000000000001]);
    const bh = adjustPValues([0.01, 0.04, 0.2], "benjamini-hochberg");
    expect(bh[0]).toBeCloseTo(0.03, 12);
    expect(bh[1]).toBeCloseTo(0.06, 12);
    expect(bh[2]).toBeCloseTo(0.2, 12);
    expect(() => adjustPValues([1.2], "bonferroni")).toThrow(/between 0 and 1/);
  });

  it("scores classifier calibration only from explicit labeled probabilities", () => {
    const metrics = evaluateCalibration([0, 1], [0.2, 0.8], 10);
    expect(metrics.n).toBe(2);
    expect(metrics.brierScore).toBeCloseTo(0.04, 12);
    expect(metrics.logLoss).toBeCloseTo(-Math.log(0.8), 12);
    expect(metrics.expectedCalibrationError).toBeCloseTo(0.2, 12);
    expect(() => evaluateCalibration([1], [1.2])).toThrow(/within \[0, 1\]/);
    expect(() => evaluateCalibration([1], [])).toThrow(/matching non-empty/);
  });
});

describe("confluence audit and finalized validation reports", () => {
  it("recomputes normalized score contributions and rejects duplicated evidence", () => {
    const layers = [layer(1, "BULLISH"), layer(2, "BULLISH", 0.5), layer(3, "BULLISH"), layer(4, "UNAVAILABLE")];
    const primary = computeConfluence(layers, DEFAULT_CONFIG);
    const audit = auditConfluence(layers, primary, DEFAULT_CONFIG);
    expect(audit.status).toBe("PASS");
    expect(audit.expectedBullish).toBeCloseTo(primary.bullishScore, 10);
    expect(audit.contributions).toHaveLength(4);
    const conflictLayers = [layer(1, "BULLISH"), layer(2, "BEARISH"), layer(3, "NEUTRAL"), layer(4, "UNAVAILABLE")];
    expect(auditConfluence(conflictLayers, computeConfluence(conflictLayers, DEFAULT_CONFIG), DEFAULT_CONFIG).status).toBe("WARNING");
    const duplicateLayers = [layer(1, "BULLISH", 1, "shared"), layer(2, "BULLISH", 1, "shared"), layer(3, "BEARISH"), layer(4, "UNAVAILABLE")];
    const duplicateAudit = auditConfluence(duplicateLayers, computeConfluence(duplicateLayers, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(duplicateAudit.status).toBe("FAIL");
    expect(duplicateAudit.duplicateEvidence).toHaveLength(1);
  });

  it("records insufficient outcomes honestly and keeps finalized browser history append-only", () => {
    const candles = (fixture as { rows: number[][] }).rows.map((row) => {
      const time = row[0];
      const open = row[1];
      const high = row[2];
      const low = row[3];
      const close = row[4];
      const volume = row[5];
      if (time === undefined || open === undefined || high === undefined || low === undefined || close === undefined || volume === undefined) throw new Error("Invalid stored test candle");
      return { time, open, high, low, close, volume };
    });
    const engineInput = buildReplayInput(candles, 2999, DEFAULT_REPLAY);
    const signal = generateSignal(engineInput, REPLAY_CONFIG);
    const report = createValidationReport({ engineInput, signal, config: REPLAY_CONFIG });
    expect(report.status).toBe("INSUFFICIENT_EVIDENCE");
    expect(report.signalOutcome).toBe(signal.signal);
    expect(report.analyticalScore).toBe(signal.evidenceScore);
    expect(report.sampleAdequacy.status).toBe("INSUFFICIENT");
    expect(report.sampleAdequacy.interval).toBeNull();
    expect(report.calibration.status).toBe("NOT_APPLICABLE");
    expect(report.rawInputsRetained).toBe(false);
    expect(report.ruleSetVersion).toBe(VALIDATION_RULES_VERSION);
    expect(report.supersedesValidationId).toBeNull();

    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    const store = createValidationStore(storage);
    expect(store.append(report)).toHaveLength(1);
    expect(store.load()[0]?.validationId).toBe(report.validationId);
    expect(() => store.append(report)).toThrow(/already exists/);
    expect(() => store.append({ ...report, validationId: "unlinked-correction", supersedesValidationId: "missing-report" })).toThrow(/existing validation report/);
    const correction = { ...report, validationId: "correction-1", reportHash: "correction-hash", supersedesValidationId: report.validationId };
    store.append(correction);
    expect(store.load()).toHaveLength(2);
    expect(store.load().find((row) => row.validationId === report.validationId)?.reportHash).toBe(report.reportHash);
    expect(store.load()[0]?.supersedesValidationId).toBe(report.validationId);
    expect(values.has(VALIDATION_STORAGE_KEY)).toBe(true);
  });

  it("does not overwrite a full validation history", () => {
    const report = {
      validationId: "one",
      reportHash: "hash",
      supersedesValidationId: null,
      createdAtUtc: "2026-11-21T00:00:00.000Z",
      checks: [],
      comparisons: [],
    } as unknown as ReturnType<typeof createValidationReport>;
    const rows = Array.from({ length: VALIDATION_RULES.history.maximumReports }, (_, index) => ({ ...report, validationId: `report-${index}` }));
    const values = new Map([[VALIDATION_STORAGE_KEY, JSON.stringify(rows)]]);
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(() => createValidationStore(storage).append(report)).toThrow(/full/);
    expect(JSON.parse(values.get(VALIDATION_STORAGE_KEY) ?? "[]")).toHaveLength(VALIDATION_RULES.history.maximumReports);
  });
});