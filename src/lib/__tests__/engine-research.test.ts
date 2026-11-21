import { describe, expect, it } from "vitest";
import fixture from "../quant/datasets/paxg-1m-2026-11-18_20.json";
import { MIN_MEANINGFUL_TRADES, performanceReport, replay, walkForward, wilson95, type ResearchTrade } from "../engine/research/ResearchEvaluator";
import type { Candle } from "../market/types";

const candles: Candle[] = (fixture as { rows: number[][] }).rows.map((r) => ({ time: r[0]!, open: r[1]!, high: r[2]!, low: r[3]!, close: r[4]!, volume: r[5]! }));

describe("research evaluation", () => {
  it("uses a real, gap-free historical dataset", () => {
    expect(candles).toHaveLength(3000);
    expect(candles.every((c, i) => i === 0 || c.time - candles[i - 1]!.time === 60)).toBe(true);
  });

  it("replay keeps every simulated trade inside its range and is reproducible", () => {
    const a = replay(candles, 1400, 2400);
    const b = replay(candles, 1400, 2400);
    expect(b.report).toEqual(a.report);
    for (const t of a.trades) {
      expect(t.signalIndex).toBeGreaterThanOrEqual(1400);
      if (t.exitIndex !== null) expect(t.exitIndex).toBeLessThan(2400);
    }
    expect(a.report.evaluations).toBeGreaterThan(0);
  });

  it("replay never sees bars after its range (look-ahead / leakage check)", () => {
    const full = replay(candles, 1400, 2000);
    const truncated = replay(candles.slice(0, 2000), 1400, 2000);
    expect(truncated.report).toEqual(full.report);
    expect(truncated.trades).toEqual(full.trades);
  });

  it("transaction costs reduce every trade's R multiple", () => {
    const free = replay(candles, 1400, 3000, { costs: { spread: 0.3, slippage: 0 } });
    const costly = replay(candles, 1400, 3000, { costs: { spread: 0.3, slippage: 0.2 } });
    const filled = free.trades.filter((t) => t.rMultiple !== null);
    expect(filled.length).toBeGreaterThan(0);
    for (const t of filled) {
      const c = costly.trades.find((x) => x.signalIndex === t.signalIndex && x.rMultiple !== null);
      if (c && c.exitReason === t.exitReason) expect(c.rMultiple!).toBeLessThan(t.rMultiple!);
    }
  });

  it("walk-forward folds are sequential and non-overlapping, and in-sample choice ignores later data", () => {
    const wf = walkForward(candles, { start: 1400, segments: 3, thresholds: [50, 70] });
    expect(wf.folds).toHaveLength(2);
    for (const f of wf.folds) {
      expect(f.outOfSample[0]).toBe(f.inSample[1]);
      expect(f.inSample[0]).toBeLessThan(f.inSample[1]);
    }
    expect(wf.folds[1]!.inSample[0]).toBe(wf.folds[0]!.outOfSample[0]);

    // Corrupt everything after fold 0's in-sample segment: its threshold choice must not change.
    const end = wf.folds[0]!.inSample[1];
    const altered = candles.map((c, i) => (i >= end ? { ...c, open: c.open + 50, high: c.high + 60, low: c.low + 40, close: c.close + 55 } : c));
    const wf2 = walkForward(altered, { start: 1400, segments: 3, thresholds: [50, 70] });
    expect(wf2.folds[0]!.chosenThreshold).toBe(wf.folds[0]!.chosenThreshold);
    expect(wf2.folds[0]!.inSampleReport).toEqual(wf.folds[0]!.inSampleReport);
  }, 60_000);

  it("Wilson 95% interval and small-sample flag", () => {
    const [lo, hi] = wilson95(5, 10)!;
    expect(lo).toBeCloseTo(0.2366, 3);
    expect(hi).toBeCloseTo(0.7634, 3);
    const t = (r: number): ResearchTrade => ({ signalId: "x", direction: "LONG", signalIndex: 0, entryIndex: 1, exitIndex: 2, entry: 1, exit: 1, risk: 1, exitReason: r > 0 ? "target1" : "invalidation", rMultiple: r });
    const rep = performanceReport([t(1.5), t(-1), t(1.2), t(-1)], 10, 4);
    expect(rep.winRate).toBe(0.5);
    expect(rep.expectancyR).toBeCloseTo(0.175, 10);
    expect(rep.profitFactor).toBeCloseTo(2.7 / 2, 10);
    expect(rep.maxDrawdownR).toBeCloseTo(1, 10);
    expect(rep.statisticallyMeaningful).toBe(false);
    expect(MIN_MEANINGFUL_TRADES).toBe(30);
  });
});
