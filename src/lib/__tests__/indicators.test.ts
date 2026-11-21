import { describe, expect, it } from "vitest";
import { anchoredVwap, atr, ema, lastValue, rsi } from "../analysis/indicators";
import type { Candle } from "../market/types";

const bar = (time: number, o: number, h: number, l: number, c: number, v = 1): Candle => ({ time, open: o, high: h, low: l, close: c, volume: v });

describe("indicators", () => {
  it("EMA seeds with the SMA and tracks a linear series one step behind", () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const out = ema(values, 3);
    expect(out[1]).toBeNull();
    expect(out[2]).toBe(2);
    expect(out[3]).toBe(3);
    expect(out[9]).toBe(9);
  });

  it("RSI is 100 for a rising series and 0 for a falling one", () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect(lastValue(rsi(up, 7))).toBe(100);
    expect(lastValue(rsi([...up].reverse(), 7))).toBe(0);
  });

  it("ATR equals the bar range when ranges are constant and there are no gaps", () => {
    const candles = Array.from({ length: 30 }, (_, i) => bar(i * 60, 100, 101, 99, 100));
    expect(lastValue(atr(candles, 14))).toBeCloseTo(2, 10);
  });

  it("anchored VWAP ignores bars before the anchor and volume-weights typical price", () => {
    const candles = [bar(0, 10, 10, 10, 10, 5), bar(60, 20, 20, 20, 20, 1), bar(120, 40, 40, 40, 40, 3)];
    const v = anchoredVwap(candles, 60);
    expect(v[0]).toBeNull();
    expect(v[2]).toBeCloseTo((20 * 1 + 40 * 3) / 4, 10);
  });
});
