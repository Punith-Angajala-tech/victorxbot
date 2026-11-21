import { applyTickToCandles } from "../candles";
import type { Candle, Tick } from "../types";

export const TIMEFRAMES = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400 } as const;
export type Timeframe = keyof typeof TIMEFRAMES;
export const TIMEFRAME_LIST = Object.keys(TIMEFRAMES) as Timeframe[];

export interface AggregatedCandle extends Candle {
  /** Number of source bars that went into this bar. */
  sourceBars: number;
  expectedBars: number;
  /** False when source bars are missing inside the bucket — gaps are never filled in. */
  complete: boolean;
}

/** Builds higher timeframes from validated, chronologically sorted lower-timeframe bars. */
export const CandleAggregator = {
  fromTick(candles: Candle[], tick: Tick, intervalSec = 60, maxBars?: number): Candle[] {
    return applyTickToCandles(candles, tick, intervalSec, maxBars);
  },

  aggregate(source: Candle[], tf: Timeframe, sourceIntervalSec = 60): AggregatedCandle[] {
    const interval = TIMEFRAMES[tf];
    if (interval < sourceIntervalSec || interval % sourceIntervalSec !== 0) {
      throw new Error(`Cannot build ${tf} from ${sourceIntervalSec}s bars`);
    }
    const expectedBars = interval / sourceIntervalSec;
    const out: AggregatedCandle[] = [];
    let prevTime = -Infinity;
    for (const c of source) {
      if (c.time <= prevTime) throw new Error("Source candles must be strictly chronological");
      prevTime = c.time;
      const bucket = Math.floor(c.time / interval) * interval;
      const last = out.at(-1);
      if (last && last.time === bucket) {
        last.high = Math.max(last.high, c.high);
        last.low = Math.min(last.low, c.low);
        last.close = c.close;
        last.volume += c.volume;
        last.sourceBars++;
        last.complete = last.sourceBars === expectedBars;
      } else {
        out.push({ ...c, time: bucket, sourceBars: 1, expectedBars, complete: expectedBars === 1 });
      }
    }
    return out;
  },

  /** Sort by time and drop later records that repeat a timestamp (first one wins). */
  normalizeSequence(candles: Candle[]): { candles: Candle[]; duplicates: number } {
    const sorted = [...candles].sort((a, b) => a.time - b.time);
    const out: Candle[] = [];
    let duplicates = 0;
    for (const c of sorted) {
      if (out.at(-1)?.time === c.time) {
        duplicates++;
        continue;
      }
      out.push(c);
    }
    return { candles: out, duplicates };
  },
};
