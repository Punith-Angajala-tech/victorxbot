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

/** Population standard deviation over a rolling window; null until `period` values exist. */
export function rollingStd(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (period < 1) return out;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    for (let k = i - period + 1; k <= i; k++) sum += values[k]!;
    const mean = sum / period;
    let sq = 0;
    for (let k = i - period + 1; k <= i; k++) sq += (values[k]! - mean) ** 2;
    out[i] = Math.sqrt(sq / period);
  }
  return out;
}

export interface DmiSeries {
  adx: Series;
  plusDI: Series;
  minusDI: Series;
}

/**
 * Wilder's DMI/ADX. +DI/−DI are defined from bar `period`; ADX (Wilder average of DX)
 * from bar `2·period − 1`. Needs at least `2·period` candles.
 */
export function adx(candles: Candle[], period: number): DmiSeries {
  const n = candles.length;
  const out: DmiSeries = { adx: new Array(n).fill(null), plusDI: new Array(n).fill(null), minusDI: new Array(n).fill(null) };
  if (period < 1 || n < 2 * period) return out;
  let trS = 0;
  let pS = 0;
  let mS = 0;
  const dxs: number[] = [];
  let adxPrev = 0;
  for (let i = 1; i < n; i++) {
    const c = candles[i]!;
    const p = candles[i - 1]!;
    const up = c.high - p.high;
    const down = p.low - c.low;
    const pdm = up > down && up > 0 ? up : 0;
    const mdm = down > up && down > 0 ? down : 0;
    const tr = trueRange(c, p);
    if (i <= period) {
      trS += tr;
      pS += pdm;
      mS += mdm;
      if (i < period) continue;
    } else {
      trS = trS - trS / period + tr;
      pS = pS - pS / period + pdm;
      mS = mS - mS / period + mdm;
    }
    const pdi = trS === 0 ? 0 : (100 * pS) / trS;
    const mdi = trS === 0 ? 0 : (100 * mS) / trS;
    out.plusDI[i] = pdi;
    out.minusDI[i] = mdi;
    const dx = pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
    dxs.push(dx);
    if (dxs.length === period) {
      adxPrev = dxs.reduce((a, b) => a + b, 0) / period;
      out.adx[i] = adxPrev;
    } else if (dxs.length > period) {
      adxPrev = (adxPrev * (period - 1) + dx) / period;
      out.adx[i] = adxPrev;
    }
  }
  return out;
}

export interface MacdSeries {
  line: Series;
  signal: Series;
  histogram: Series;
}

/** MACD: EMA(fast) − EMA(slow); signal = EMA(signalPeriod) of the line; histogram = line − signal. */
export function macd(values: number[], fast = 12, slow = 26, signalPeriod = 9): MacdSeries {
  const n = values.length;
  const ef = ema(values, fast);
  const es = ema(values, slow);
  const line: Series = values.map((_, i) => (ef[i] != null && es[i] != null ? ef[i]! - es[i]! : null));
  const start = line.findIndex((v) => v !== null);
  const signal: Series = new Array(n).fill(null);
  const histogram: Series = new Array(n).fill(null);
  if (start < 0) return { line, signal, histogram };
  const sig = ema(line.slice(start) as number[], signalPeriod);
  for (let k = 0; k < sig.length; k++) {
    const i = start + k;
    signal[i] = sig[k] ?? null;
    if (signal[i] !== null) histogram[i] = line[i]! - signal[i]!;
  }
  return { line, signal, histogram };
}

export interface BollingerSeries {
  middle: Series;
  upper: Series;
  lower: Series;
  /** (close − lower) / (upper − lower). */
  percentB: Series;
  /** (upper − lower) / middle. */
  bandwidth: Series;
}

/** Bollinger Bands: SMA(period) ± k · population standard deviation. */
export function bollinger(values: number[], period = 20, k = 2): BollingerSeries {
  const middle = sma(values, period);
  const sd = rollingStd(values, period);
  const upper: Series = middle.map((m, i) => (m === null ? null : m + k * sd[i]!));
  const lower: Series = middle.map((m, i) => (m === null ? null : m - k * sd[i]!));
  const percentB: Series = values.map((v, i) => {
    const u = upper[i];
    const l = lower[i];
    if (u == null || l == null) return null;
    return u === l ? 0.5 : (v - l) / (u - l);
  });
  const bandwidth: Series = middle.map((m, i) => (m === null || m === 0 ? null : (upper[i]! - lower[i]!) / m));
  return { middle, upper, lower, percentB, bandwidth };
}
