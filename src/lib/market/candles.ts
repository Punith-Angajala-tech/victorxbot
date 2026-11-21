import { mid, round2, type Candle, type Tick } from "./types";

/** Fold a tick into the bar series; starts a new bar when the tick crosses a bucket boundary. */
export function applyTickToCandles(
  candles: Candle[],
  tick: Tick,
  intervalSec: number,
  maxBars = 900,
): Candle[] {
  const bucket = Math.floor(tick.time / 1000 / intervalSec) * intervalSec;
  const price = round2(mid(tick));
  const last = candles.at(-1);

  if (!last || bucket > last.time) {
    const open = last ? last.close : price;
    const bar: Candle = {
      time: bucket,
      open,
      high: Math.max(open, price),
      low: Math.min(open, price),
      close: price,
      volume: 1,
    };
    const next = [...candles, bar];
    return next.length > maxBars ? next.slice(next.length - maxBars) : next;
  }
  if (bucket < last.time) return candles; // late tick for a closed bar: ignored

  const next = candles.slice();
  next[next.length - 1] = {
    ...last,
    high: Math.max(last.high, price),
    low: Math.min(last.low, price),
    close: price,
    volume: last.volume + 1,
  };
  return next;
}

/** Aggregate lower-timeframe bars into `intervalSec` bars (e.g. 1m → 5m). */
export function aggregateCandles(candles: Candle[], intervalSec: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const bucket = Math.floor(c.time / intervalSec) * intervalSec;
    const last = out.at(-1);
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c, time: bucket });
    }
  }
  return out;
}
