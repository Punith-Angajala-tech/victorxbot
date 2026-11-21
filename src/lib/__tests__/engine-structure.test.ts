import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../engine/config";
import { validateTimeframe } from "../engine/DataValidationService";
import { classifyBreakouts, detectLiquiditySweep, type LiquidityPool } from "../engine/LiquidityEngine";
import { buildStructureLayer } from "../engine/layers";
import { analyzeStructure, detectSignificantSwings, detectStructureEvents } from "../engine/MarketStructureEngine";
import { detectDisplacement, detectFairValueGaps, detectPatterns } from "../engine/PriceActionEngine";
import { classifyTickMoves, tickImbalance, tickWindows } from "../engine/TickIntelligenceEngine";
import { aggregateCompleted, completedOnly } from "../engine/timeframes";
import type { Candle } from "../market/types";

const bar = (i: number, o: number, h: number, l: number, c: number, interval = 60): Candle => ({ time: i * interval, open: o, high: h, low: l, close: c, volume: 1 });
/** Bars whose closes follow `path`, each with a ±0.2 range. */
const fromPath = (path: number[]) => path.map((p, i) => bar(i, path[i - 1] ?? p, Math.max(p, path[i - 1] ?? p) + 0.2, Math.min(p, path[i - 1] ?? p) - 0.2, p));
const zig = (pts: number[], steps = 4) => {
  const out: number[] = [];
  for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < steps; s++) out.push(pts[k]! + ((pts[k + 1]! - pts[k]!) * s) / steps);
  out.push(pts.at(-1)!);
  return out;
};

describe("market structure", () => {
  it("labels HH/HL in an up-staircase and filters minor swings by amplitude", () => {
    const candles = fromPath(zig([100, 110, 105, 115, 110, 120, 116]));
    const swings = detectSignificantSwings(candles, 2, 2);
    expect(swings.map((s) => s.label)).toEqual([null, null, "HH", "HL", "HH"]);
    // With a minimum amplitude larger than any leg, only the first swing survives.
    expect(detectSignificantSwings(candles, 2, 50)).toHaveLength(1);
  });

  it("classifies a break in trend direction as BOS and against it as CHoCH", () => {
    // Up-staircase, then a collapse through the last higher low.
    const candles = fromPath(zig([100, 110, 105, 115, 110, 120, 100]));
    const swings = detectSignificantSwings(candles, 2, 2);
    const ev = detectStructureEvents(candles, swings, "1m", 2);
    expect(ev.map((e) => `${e.type}:${e.direction}`)).toEqual(["BOS:bullish", "BOS:bullish", "CHoCH:bearish"]);
    expect(ev.at(-1)!.price).toBeCloseTo(swings.filter((s) => s.type === "low").at(-1)!.price, 6);
  });

  it("a wick through a swing without a close beyond it is not a structure break", () => {
    const candles = fromPath(zig([100, 110, 105, 108]));
    const swings = detectSignificantSwings(candles, 2, 2);
    const high = swings.find((s) => s.type === "high")!;
    candles.push(bar(candles.length, 107, high.price + 1, 106.8, 107.5)); // wick above, close below
    expect(detectStructureEvents(candles, swings, "1m", 2).filter((e) => e.direction === "bullish" && e.index === candles.length - 1)).toHaveLength(0);
  });
});

describe("liquidity", () => {
  const pool: LiquidityPool = { side: "sell-side", price: 100, time: 0, index: 2, timeframe: "1m", source: "swing-low", touches: 1 };
  const base = () => [bar(0, 102, 102.5, 101.5, 102), bar(1, 102, 102.5, 100.5, 101), bar(2, 101, 101.2, 100, 100.8), bar(3, 100.8, 101.5, 100.6, 101.2), bar(4, 101.2, 101.6, 100.9, 101.4), bar(5, 101.4, 101.8, 101, 101.5)];
  const cfg = DEFAULT_CONFIG.liquidity;

  it("requires penetration, close back above and a rejection wick", () => {
    const c = [...base(), bar(6, 101, 101.2, 99.4, 100.9)];
    const s = detectLiquiditySweep(c, [pool], cfg, 1, 2)!;
    expect(s.direction).toBe("bullish");
    expect(s.status).toBe("candidate");
    expect(s.penetration).toBeCloseTo(0.6, 6);
  });

  it("is confirmed when the next completed bar also closes above the level", () => {
    const c = [...base(), bar(6, 101, 101.2, 99.4, 100.9), bar(7, 100.9, 101.5, 100.7, 101.3)];
    expect(detectLiquiditySweep(c, [pool], cfg, 1, 2)!.status).toBe("confirmed");
  });

  it("a wick alone is not a sweep: closing below the level fails", () => {
    const c = [...base(), bar(6, 100.5, 100.6, 99.4, 99.6)];
    expect(detectLiquiditySweep(c, [pool], cfg, 1, 2)).toBeNull();
  });

  it("a small rejection wick fails the rejection condition", () => {
    // Range 99.9–101.9, lower wick 0.1 (5% of range).
    const c = [...base(), bar(6, 100, 101.9, 99.9, 101.8)];
    expect(detectLiquiditySweep(c, [pool], cfg, 1, 2)).toBeNull();
  });

  it("distinguishes a held breakout from a false breakout", () => {
    const up: LiquidityPool = { ...pool, side: "buy-side", price: 105, index: 0 };
    const held = [bar(0, 104, 105, 103, 104), bar(1, 104, 104.5, 103.5, 104.2), bar(2, 104.2, 106, 104, 105.5), bar(3, 105.5, 106, 105.2, 105.8), bar(4, 105.8, 106.2, 105.3, 105.9), bar(5, 105.9, 106.4, 105.5, 106)];
    expect(classifyBreakouts(held, [up], 20, 3)[0]!.kind).toBe("breakout");
    const failed = [...held.slice(0, 4), bar(4, 105.8, 105.9, 104.2, 104.5)];
    expect(classifyBreakouts(failed, [up], 20, 3)[0]!.kind).toBe("false-breakout");
  });
});

describe("price action", () => {
  it("detects a bullish FVG only from the three-candle relationship and tracks mitigation", () => {
    const c = [bar(0, 100, 101, 99.5, 100.8), bar(1, 100.8, 104, 100.7, 103.8), bar(2, 103.8, 105, 102, 104.5)];
    const g = detectFairValueGaps(c, "1m", 0.1)[0]!;
    expect(g).toMatchObject({ type: "bullish", bottom: 101, top: 102, mitigation: "unmitigated" });
    expect(detectFairValueGaps([...c, bar(3, 104.5, 104.6, 101.6, 102)], "1m", 0.1)[0]!.mitigation).toBe("partial");
    expect(detectFairValueGaps([...c, bar(3, 104.5, 104.6, 100.9, 101)], "1m", 0.1)[0]!.mitigation).toBe("mitigated");
    // Overlapping wicks (bar0.high ≥ bar2.low) are not a gap.
    expect(detectFairValueGaps([bar(0, 100, 102.5, 99.5, 100.8), c[1]!, c[2]!], "1m", 0.1)).toHaveLength(0);
  });

  it("flags displacement by ATR-normalised body and body/range ratio", () => {
    const quiet = Array.from({ length: 20 }, (_, i) => bar(i, 100, 100.6, 99.6, 100.2));
    const big = bar(20, 100.2, 103.1, 100.1, 103);
    const d = detectDisplacement([...quiet, big], 1, DEFAULT_CONFIG.priceAction)!;
    expect(d.direction).toBe("bullish");
    expect(d.bodyAtr).toBeCloseTo(2.8, 6);
    expect(detectDisplacement([...quiet, bar(20, 100.2, 104, 98, 101)], 1, DEFAULT_CONFIG.priceAction)).toBeNull(); // body only 13% of range
  });

  it("detects engulfing and pin-bar candidates", () => {
    const p = detectPatterns([bar(0, 101, 101.2, 99.8, 100), bar(1, 99.9, 101.6, 99.8, 101.5)], DEFAULT_CONFIG.priceAction);
    expect(p.map((x) => x.kind)).toContain("bullish-engulfing");
    const pin = detectPatterns([bar(0, 100, 100.5, 99.5, 100.2), bar(1, 100.2, 100.5, 97, 100.4)], DEFAULT_CONFIG.priceAction);
    expect(pin.map((x) => x.kind)).toContain("bullish-pin");
  });
});

describe("tick intelligence", () => {
  it("imbalance = (up − down) / (up + down), 0 on zero denominator", () => {
    expect(tickImbalance(7, 3)).toBeCloseTo(0.4, 10);
    expect(tickImbalance(0, 0)).toBe(0);
  });

  it("counts moves per 5-second window using the previous tick as the reference", () => {
    const t = (ms: number, p: number) => ({ time: ms, bid: p - 0.1, ask: p + 0.1 });
    const ticks = [t(1000, 10), t(6000, 11), t(7000, 12), t(8000, 12), t(9000, 11)];
    expect(classifyTickMoves(ticks)).toEqual({ up: 2, down: 1, flat: 1 });
    const w = tickWindows(ticks, 10_000, 5000, 2);
    expect(w[1]).toMatchObject({ ticks: 4, up: 2, down: 1, flat: 1 });
    expect(w[1]!.imbalance).toBeCloseTo(1 / 3, 10);
  });
});

describe("multi-timeframe", () => {
  it("aggregates only complete, elapsed buckets", () => {
    const m = Array.from({ length: 13 }, (_, i) => bar(i + 2, 100 + i, 101 + i, 99 + i, 100.5 + i));
    // Minutes 2..14: bucket 0–4 partial (2,3,4), bucket 5–9 complete, bucket 10–14 complete but forming at now = 14:30.
    const { candles, incomplete } = aggregateCompleted(m, "5m", 14 * 60 + 30);
    expect(candles.map((c) => c.time)).toEqual([300]);
    expect(candles[0]).toMatchObject({ open: 103, high: 108, low: 102, close: 107.5 });
    expect(incomplete).toBe(2);
    expect(completedOnly(m, "1m", 14 * 60_000 + 30_000).length).toBe(12);
  });

  it("weights timeframe structure and reports missing timeframes as degraded", () => {
    const up = fromPath(zig([100, 110, 105, 115, 110, 120, 116, 126, 121, 131], 12));
    const sec = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400 } as const;
    const tf = (t: keyof typeof sec, src: Candle[]) => {
      const c = src.map((x, i) => ({ ...x, time: i * sec[t] }));
      return validateTimeframe({ timeframe: t, candles: c, provenance: "historical", source: "t", fetchedAt: null, error: null }, c.length * sec[t] * 1000, { ...DEFAULT_CONFIG, minBars: { ...DEFAULT_CONFIG.minBars, "1m": 50, "5m": 50, "15m": 50 } }, false);
    };
    const q = { "1m": tf("1m", up), "5m": tf("5m", up), "15m": tf("15m", up), "1h": tf("1h", []), "4h": tf("4h", []) };
    const layer = buildStructureLayer(analyzeStructure(q, DEFAULT_CONFIG), DEFAULT_CONFIG, 0);
    expect(layer.direction).toBe("BULLISH");
    expect(layer.status).toBe("DEGRADED");
    expect(layer.dataQuality).toBeCloseTo((2 + 1.5 + 1) / 10, 10);
  });
});
