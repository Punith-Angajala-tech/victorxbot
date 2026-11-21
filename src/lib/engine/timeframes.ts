import type { Candle } from "../market/types";
import { TF_SECONDS, type Timeframe } from "./types";

/**
 * Build higher-timeframe bars from 1m bars. Only buckets whose every constituent minute is
 * present AND whose period has fully elapsed by `nowSec` are emitted — partial buckets are
 * reported, never emitted.
 */
export function aggregateCompleted(candles1m: Candle[], timeframe: Timeframe, nowSec: number): { candles: Candle[]; incomplete: number } {
  const interval = TF_SECONDS[timeframe];
  const expected = interval / 60;
  const out: Candle[] = [];
  let incomplete = 0;
  let cur: Candle | null = null;
  let count = 0;
  const flush = () => {
    if (!cur) return;
    if (count === expected && cur.time + interval <= nowSec) out.push(cur);
    else incomplete++;
  };
  for (const c of candles1m) {
    const bucket = Math.floor(c.time / interval) * interval;
    if (cur && cur.time === bucket) {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
      count++;
    } else {
      flush();
      cur = { ...c, time: bucket };
      count = 1;
    }
  }
  flush();
  return { candles: out, incomplete };
}

/** Bars whose period has fully elapsed by `nowMs` (drops the forming bar and anything in the future). */
export function completedOnly(candles: Candle[], timeframe: Timeframe, nowMs: number): Candle[] {
  const interval = TF_SECONDS[timeframe];
  const nowSec = nowMs / 1000;
  let end = candles.length;
  while (end > 0 && candles[end - 1]!.time + interval > nowSec) end--;
  return end === candles.length ? candles : candles.slice(0, end);
}
