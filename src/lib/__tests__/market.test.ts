import { describe, expect, it } from "vitest";
import { detectFVGs, detectSweep, findSwings, runConfluence } from "../analysis/algorithms";
import { decideDirection, runAnalysis } from "../analysis/pipeline";
import { aggregateCandles, applyTickToCandles } from "../market/candles";
import { SimulatedXauFeed } from "../market/simulator";
import type { Candle } from "../market/types";
import { detectGaps, filterDuplicateTicks, validateCandle } from "../market/validation";

const bar = (time: number, o: number, h: number, l: number, c: number): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 10 });

describe("data validation", () => {
  it("flags a bar whose high is below its body", () => {
    expect(validateCandle(bar(0, 10, 9, 8, 9.5))).toContain("high below body");
  });
  it("detects missing bars", () => {
    const gaps = detectGaps([bar(0, 1, 1, 1, 1), bar(60, 1, 1, 1, 1), bar(300, 1, 1, 1, 1)], 60);
    expect(gaps).toEqual([{ from: 60, to: 300, missingBars: 3 }]);
  });
  it("removes exact duplicate ticks only", () => {
    const t = { time: 1, bid: 1, ask: 2 };
    const { kept, removed } = filterDuplicateTicks([t, { ...t }, { ...t, time: 2 }]);
    expect(removed).toBe(1);
    expect(kept).toHaveLength(2);
  });
  it("folds ticks into the current 1m bar and opens a new bar on the next minute", () => {
    let c: Candle[] = [bar(0, 100, 100, 100, 100)];
    c = applyTickToCandles(c, { time: 30_000, bid: 101, ask: 101 }, 60);
    expect(c).toHaveLength(1);
    expect(c[0]?.high).toBe(101);
    c = applyTickToCandles(c, { time: 61_000, bid: 99, ask: 99 }, 60);
    expect(c).toHaveLength(2);
    expect(c[1]?.open).toBe(101);
  });
  it("aggregates five 1m bars into one 5m bar", () => {
    const m1 = [0, 60, 120, 180, 240].map((t, i) => bar(t, 100 + i, 105 + i, 95 - i, 101 + i));
    expect(aggregateCandles(m1, 300)).toEqual([{ time: 0, open: 100, high: 109, low: 91, close: 105, volume: 50 }]);
  });
});

describe("algorithm B", () => {
  it("finds a bullish FVG when bar[i-2].high < bar[i].low", () => {
    const g = detectFVGs([bar(0, 10, 11, 9, 10.5), bar(60, 10.5, 14, 10.4, 13.8), bar(120, 13.8, 15, 12, 14.5)]);
    expect(g[0]).toMatchObject({ type: "bullish", bottom: 11, top: 12, mitigated: false });
  });

  it("detects a sell-side sweep: wick below the last swing low, close back above", () => {
    const c = [
      bar(0, 105, 106, 104, 105),
      bar(60, 105, 105.5, 103, 103.5),
      bar(120, 103.5, 104, 100, 102), // swing low 100
      bar(180, 102, 104, 101.5, 103.5),
      bar(240, 103.5, 105, 102.5, 104.5),
      bar(300, 104.5, 105, 103, 103.2),
      bar(360, 103.2, 103.5, 99.2, 101.4), // sweeps 100, closes above
    ];
    const swings = findSwings(c);
    expect(swings.some((s) => s.type === "low" && s.price === 100)).toBe(true);
    expect(detectSweep(c, swings)).toMatchObject({ direction: "bullish", sweptLevel: 100 });
  });
});

describe("algorithm C", () => {
  it("reports full bullish alignment on a steady uptrend", () => {
    const m1 = Array.from({ length: 300 }, (_, i) => bar(i * 60, 100 + i * 0.1, 100.2 + i * 0.1, 99.9 + i * 0.1, 100.1 + i * 0.1));
    const r = runConfluence({ candles1m: m1, candles5m: aggregateCandles(m1, 300), nowMs: 300 * 60_000 });
    expect(r.bias).toBe("bullish");
    expect(r.data.bullVotes).toBe(3);
  });
});

describe("pipeline", () => {
  it("requires a regime pass and a 2-of-3 consensus", () => {
    const layer = (bias: "bullish" | "bearish" | "neutral", pass = true) => ({ bias, pass }) as never;
    expect(decideDirection({ A: layer("neutral"), B: layer("bullish"), C: layer("bullish"), D: layer("neutral") }, true)).toEqual({ direction: "bullish", agreeing: 2 });
    expect(decideDirection({ A: layer("neutral"), B: layer("bullish"), C: layer("bearish"), D: layer("bullish") }, true).direction).toBe("neutral");
    expect(decideDirection({ A: layer("neutral", false), B: layer("bullish"), C: layer("bullish"), D: layer("bullish") }, true).direction).toBe("neutral");
  });

  it("returns no direction and no levels when the feed is stale", () => {
    const now = Date.parse("2026-11-21T11:32:00Z");
    const feed = new SimulatedXauFeed({ seed: 7, nowMs: now });
    const r = runAnalysis({ candles1m: feed.history, ticks: [], spread: 0.3, nowMs: now, lastUpdateMs: now - 60_000, provenance: "simulated", source: "test" });
    expect(r.freshness).toBe("stale");
    expect(r.direction).toBe("neutral");
    expect(r.tp1).toBeNull();
    expect(r.illustrativeScore).toBe(0);
  });
});
