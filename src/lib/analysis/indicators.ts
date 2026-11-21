import type { Candle } from "../market/types";

export type Series = (number | null)[];

export function lastValue(series: Series): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i];
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

export function sma(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Exponential moving average, seeded with the SMA of the first `period` values. */
export function ema(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length < period || period < 1) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function toRsi(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/** Wilder's RSI. */
export function rsi(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = toRsi(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = toRsi(avgGain, avgLoss);
  }
  return out;
}

export function trueRange(c: Candle, prev?: Candle): number {
  if (!prev) return c.high - c.low;
  return Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
}

/** Wilder's Average True Range. */
export function atr(candles: Candle[], period: number): Series {
  const out: Series = new Array(candles.length).fill(null);
  if (candles.length < period) return out;
  const tr = candles.map((c, i) => trueRange(c, i > 0 ? candles[i - 1] : undefined));
  let prev = 0;
  for (let i = 0; i < period; i++) prev += tr[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]!) / period;
    out[i] = prev;
  }
  return out;
}

/** VWAP anchored at `anchorTimeSec` using typical price (H+L+C)/3. Bars before the anchor are null. */
export function anchoredVwap(candles: Candle[], anchorTimeSec: number): Series {
  let pv = 0;
  let vol = 0;
  return candles.map((c) => {
    if (c.time < anchorTimeSec) return null;
    const tp = (c.high + c.low + c.close) / 3;
    pv += tp * c.volume;
    vol += c.volume;
    return vol > 0 ? pv / vol : null;
  });
}

/** Kaufman efficiency ratio over the last `period` changes: 1 = clean trend, ~0 = noise. */
export function efficiencyRatio(values: number[], period: number): number | null {
  if (values.length <= period) return null;
  const slice = values.slice(-period - 1);
  const net = Math.abs(slice.at(-1)! - slice[0]!);
  let path = 0;
  for (let i = 1; i < slice.length; i++) path += Math.abs(slice[i]! - slice[i - 1]!);
  return path === 0 ? 0 : net / path;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
