import { describe, expect, it } from "vitest";
import { adx, anchoredVwap, atr, bollinger, ema, lastValue, macd, rsi } from "../analysis/indicators";
import { computeIndicators, dailyVwap } from "../engine/TechnicalIndicatorEngine";
import { DEFAULT_CONFIG } from "../engine/config";
import { validateTimeframe } from "../engine/DataValidationService";
import type { Candle } from "../market/types";

const bar = (time: number, o: number, h: number, l: number, c: number, v = 1): Candle => ({ time, open: o, high: h, low: l, close: c, volume: v });
const rising = (n: number, step = 1, interval = 60) => Array.from({ length: n }, (_, i) => bar(i * interval, 100 + i * step, 101 + i * step, 99 + i * step, 100 + i * step + 0.5));

describe("engine indicators", () => {
  it("EMA of a linear series lags by (period − 1) / 2", () => {
    const v = Array.from({ length: 60 }, (_, i) => i);
    expect(lastValue(ema(v, 9))).toBeCloseTo(59 - 4, 10);
    expect(lastValue(ema(v, 21))).toBeCloseTo(59 - 10, 10);
  });

  it("RSI uses Wilder smoothing (hand-computed, period 2)", () => {
    // gains 1,1 → 100; loss 1 → avgG 0.5 / avgL 0.5 → 50; gain 1 → 0.75 / 0.25 → RS 3 → 75
    const r = rsi([10, 11, 12, 11, 12], 2);
    expect(r[1]).toBeNull();
    expect(r[2]).toBe(100);
    expect(r[3]).toBeCloseTo(50, 10);
    expect(r[4]).toBeCloseTo(75, 10);
  });

  it("ATR includes gaps through the true range", () => {
    const c = [bar(0, 100, 101, 99, 100), bar(60, 105, 106, 104, 105)];
    // TR of bar 2 = max(2, |106 − 100|, |104 − 100|) = 6 → ATR(2) = (2 + 6) / 2
    expect(lastValue(atr(c, 2))).toBe(4);
  });

  it("ADX is 100 for a one-directional series with no down moves, and +DI dominates", () => {
    const d = adx(rising(60), 14);
    expect(lastValue(d.adx)).toBeCloseTo(100, 6);
    expect(lastValue(d.minusDI)).toBe(0);
    expect(lastValue(d.plusDI)!).toBeGreaterThan(0);
    expect(d.adx[26]).toBeNull();
    expect(d.adx[27]).not.toBeNull(); // first ADX at 2·period − 1
  });

  it("ADX is unavailable with fewer than 2·period candles", () => {
    expect(lastValue(adx(rising(27), 14).adx)).toBeNull();
  });

  it("MACD of a linear series: line = (26 − 12) / 2 = 7, histogram 0", () => {
    const v = Array.from({ length: 80 }, (_, i) => i);
    const m = macd(v);
    expect(lastValue(m.line)).toBeCloseTo(7, 10);
    expect(lastValue(m.signal)).toBeCloseTo(7, 10);
    expect(lastValue(m.histogram)).toBeCloseTo(0, 10);
    expect(m.signal[32]).toBeNull();
    expect(m.signal[33]).not.toBeNull();
  });

  it("Bollinger bands use the population standard deviation", () => {
    const v = Array.from({ length: 20 }, (_, i) => i + 1);
    const b = bollinger(v, 20, 2);
    const sd = Math.sqrt((20 * 20 - 1) / 12);
    expect(lastValue(b.middle)).toBeCloseTo(10.5, 10);
    expect(lastValue(b.upper)).toBeCloseTo(10.5 + 2 * sd, 10);
    expect(lastValue(b.lower)).toBeCloseTo(10.5 - 2 * sd, 10);
    expect(lastValue(b.percentB)).toBeCloseTo((20 - (10.5 - 2 * sd)) / (4 * sd), 10);
  });

  it("VWAP volume-weights typical price from the anchor", () => {
    const c = [bar(0, 10, 12, 8, 10, 1), bar(60, 10, 22, 18, 20, 3)];
    expect(lastValue(anchoredVwap(c, 0))).toBeCloseTo((10 * 1 + 20 * 3) / 4, 10);
  });

  it("daily VWAP is unavailable when bars don't reach back to 00:00 UTC", () => {
    const day = 86_400 * 20_000;
    expect(dailyVwap([bar(day + 60, 1, 1, 1, 1)]).covered).toBe(false);
    expect(dailyVwap([bar(day, 1, 1, 1, 1), bar(day + 60, 2, 2, 2, 2)]).value).toBeCloseTo(1.5, 10);
  });

  it("indicators report warm-up instead of values when history is short", () => {
    const q = validateTimeframe({ timeframe: "1h", candles: rising(100, 1, 3600), provenance: "historical", source: "t", fetchedAt: null, error: null }, 100 * 3600 * 1000, DEFAULT_CONFIG, false);
    const empty = (tf: "1m" | "5m" | "15m" | "4h") => validateTimeframe({ timeframe: tf, candles: [], provenance: "historical", source: "t", fetchedAt: null, error: null }, 0, DEFAULT_CONFIG, false);
    const set = computeIndicators({ "1m": empty("1m"), "5m": empty("5m"), "15m": empty("15m"), "1h": q, "4h": empty("4h") }, DEFAULT_CONFIG);
    const r = set.byTimeframe["1h"][0]!;
    expect(r.valid).toBe(false);
    expect(r.value).toBeNull();
    expect(r.vote).toBe("neutral");
    expect(r.reason).toBe("Warm-up: 100/400 completed bars");
  });
});
