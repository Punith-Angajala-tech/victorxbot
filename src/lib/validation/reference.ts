import type { Candle } from "../market/types";

export type MaybeNumber = number | null;
export type NumberSeries = MaybeNumber[];

export interface DmiReference {
  adx: NumberSeries;
  plusDI: NumberSeries;
  minusDI: NumberSeries;
}

export interface MacdReference {
  line: NumberSeries;
  signal: NumberSeries;
  histogram: NumberSeries;
}

export interface BollingerReference {
  middle: NumberSeries;
  upper: NumberSeries;
  lower: NumberSeries;
  standardDeviation: NumberSeries;
  percentB: NumberSeries;
  bandwidth: NumberSeries;
}

const empty = (length: number): NumberSeries => Array.from({ length }, () => null);
const validPeriod = (period: number): boolean => Number.isInteger(period) && period > 0;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** SMA-seeded EMA; each missing observation restarts the warm-up window. */
export function emaReference(values: readonly MaybeNumber[], period: number): NumberSeries {
  const out = empty(values.length);
  if (!validPeriod(period)) return out;
  const alpha = 2 / (period + 1);
  let run = 0;
  let seed = 0;
  let previous: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!finite(value)) {
      run = 0;
      seed = 0;
      previous = null;
      continue;
    }
    run++;
    if (run <= period) {
      seed += value;
      if (run === period) {
        previous = seed / period;
        out[i] = previous;
      }
    } else if (previous !== null) {
      previous = alpha * value + (1 - alpha) * previous;
      out[i] = previous;
    }
  }
  return out;
}

function rsiValue(averageGain: number, averageLoss: number): number {
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + averageGain / averageLoss);
}

/** Wilder RSI, with explicit gain/loss smoothing and neutral no-movement handling. */
export function rsiReference(values: readonly MaybeNumber[], period: number): NumberSeries {
  const out = empty(values.length);
  if (!validPeriod(period)) return out;
  let previous: number | null = null;
  let count = 0;
  let gainSum = 0;
  let lossSum = 0;
  let averageGain: number | null = null;
  let averageLoss: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!finite(value)) {
      previous = null;
      count = 0;
      gainSum = 0;
      lossSum = 0;
      averageGain = null;
      averageLoss = null;
      continue;
    }
    if (previous === null) {
      previous = value;
      continue;
    }
    const change = value - previous;
    previous = value;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    if (count < period) {
      gainSum += gain;
      lossSum += loss;
      count++;
      if (count === period) {
        averageGain = gainSum / period;
        averageLoss = lossSum / period;
        out[i] = rsiValue(averageGain, averageLoss);
      }
    } else if (averageGain !== null && averageLoss !== null) {
      averageGain = (averageGain * (period - 1) + gain) / period;
      averageLoss = (averageLoss * (period - 1) + loss) / period;
      out[i] = rsiValue(averageGain, averageLoss);
    }
  }
  return out;
}

export function rsiStateReference(values: readonly MaybeNumber[], period: number): { averageGain: number | null; averageLoss: number | null } {
  if (!validPeriod(period)) return { averageGain: null, averageLoss: null };
  let previous: number | null = null;
  let count = 0;
  let gainSum = 0;
  let lossSum = 0;
  let averageGain: number | null = null;
  let averageLoss: number | null = null;
  for (const value of values) {
    if (!finite(value)) {
      previous = null;
      count = 0;
      gainSum = 0;
      lossSum = 0;
      averageGain = null;
      averageLoss = null;
      continue;
    }
    if (previous === null) {
      previous = value;
      continue;
    }
    const change = value - previous;
    previous = value;
    if (count < period) {
      gainSum += Math.max(change, 0);
      lossSum += Math.max(-change, 0);
      count++;
      if (count === period) {
        averageGain = gainSum / period;
        averageLoss = lossSum / period;
      }
    } else if (averageGain !== null && averageLoss !== null) {
      averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
      averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    }
  }
  return { averageGain, averageLoss };
}

export function trueRangeReference(candle: Candle, previous?: Candle): number {
  if (!previous) return candle.high - candle.low;
  return Math.max(candle.high - candle.low, Math.abs(candle.high - previous.close), Math.abs(candle.low - previous.close));
}

/** SMA-seeded Wilder ATR with the previous-close gap included in true range. */
export function atrReference(candles: readonly Candle[], period: number): NumberSeries {
  const out = empty(candles.length);
  if (!validPeriod(period) || candles.some((c) => ![c.open, c.high, c.low, c.close, c.volume, c.time].every(Number.isFinite))) return out;
  if (candles.length < period) return out;
  const ranges = candles.map((candle, i) => trueRangeReference(candle, i > 0 ? candles[i - 1] : undefined));
  let average = 0;
  for (let i = 0; i < period; i++) average += ranges[i] ?? 0;
  average /= period;
  out[period - 1] = average;
  for (let i = period; i < candles.length; i++) {
    const range = ranges[i];
    if (range === undefined) continue;
    average = (average * (period - 1) + range) / period;
    out[i] = average;
  }
  return out;
}

/** Wilder directional movement and ADX, including documented first-output indices. */
export function adxReference(candles: readonly Candle[], period: number): DmiReference {
  const n = candles.length;
  const result: DmiReference = { adx: empty(n), plusDI: empty(n), minusDI: empty(n) };
  if (!validPeriod(period) || n < 2 * period || candles.some((c) => ![c.open, c.high, c.low, c.close, c.volume, c.time].every(Number.isFinite))) return result;
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  let previousAdx: number | null = null;
  const dxValues: number[] = [];
  for (let i = 1; i < n; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    if (!current || !previous) continue;
    const up = current.high - previous.high;
    const down = previous.low - current.low;
    const plusMove = up > down && up > 0 ? up : 0;
    const minusMove = down > up && down > 0 ? down : 0;
    const range = trueRangeReference(current, previous);
    if (i <= period) {
      trSum += range;
      plusSum += plusMove;
      minusSum += minusMove;
    } else {
      trSum = trSum - trSum / period + range;
      plusSum = plusSum - plusSum / period + plusMove;
      minusSum = minusSum - minusSum / period + minusMove;
    }
    if (i < period) continue;
    const plusDI = trSum === 0 ? 0 : (100 * plusSum) / trSum;
    const minusDI = trSum === 0 ? 0 : (100 * minusSum) / trSum;
    result.plusDI[i] = plusDI;
    result.minusDI[i] = minusDI;
    const denominator = plusDI + minusDI;
    const dx = denominator === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / denominator;
    dxValues.push(dx);
    if (dxValues.length === period) {
      previousAdx = dxValues.reduce((sum, value) => sum + value, 0) / period;
      result.adx[i] = previousAdx;
    } else if (dxValues.length > period && previousAdx !== null) {
      previousAdx = (previousAdx * (period - 1) + dx) / period;
      result.adx[i] = previousAdx;
    }
  }
  return result;
}

/** Cumulative typical-price VWAP; the anchor boundary resets the accumulated numerator/volume. */
export function vwapReference(candles: readonly Candle[], anchorTimeSec: number): NumberSeries {
  let weightedPrice = 0;
  let totalVolume = 0;
  return candles.map((candle) => {
    if (candle.time < anchorTimeSec) return null;
    if (![candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite) || candle.volume < 0) return null;
    const typicalPrice = (candle.high + candle.low + candle.close) / 3;
    weightedPrice += typicalPrice * candle.volume;
    totalVolume += candle.volume;
    return totalVolume > 0 ? weightedPrice / totalVolume : null;
  });
}

export function macdReference(values: readonly MaybeNumber[], fast = 12, slow = 26, signalPeriod = 9): MacdReference {
  const fastEma = emaReference(values, fast);
  const slowEma = emaReference(values, slow);
  const line = values.map((_, i) => {
    const f = fastEma[i];
    const s = slowEma[i];
    return f === null || f === undefined || s === null || s === undefined ? null : f - s;
  });
  const signal = emaReference(line, signalPeriod);
  const histogram = line.map((value, i) => {
    const sig = signal[i];
    return value === null || sig === null || sig === undefined ? null : value - sig;
  });
  return { line, signal, histogram };
}

/** Simple moving mean and population standard deviation, matching the engine's declared bands convention. */
export function bollingerReference(values: readonly MaybeNumber[], period = 20, deviations = 2): BollingerReference {
  const middle = empty(values.length);
  const upper = empty(values.length);
  const lower = empty(values.length);
  const standardDeviation = empty(values.length);
  const percentB = empty(values.length);
  const bandwidth = empty(values.length);
  if (!validPeriod(period) || !Number.isFinite(deviations) || deviations < 0) return { middle, upper, lower, standardDeviation, percentB, bandwidth };
  for (let end = period - 1; end < values.length; end++) {
    const start = end - period + 1;
    const window = values.slice(start, end + 1);
    if (!window.every(finite)) continue;
    const average = window.reduce((sum, value) => sum + value, 0) / period;
    const variance = window.reduce((sum, value) => sum + (value - average) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    const high = average + deviations * sd;
    const low = average - deviations * sd;
    const current = window[window.length - 1];
    if (current === undefined) continue;
    middle[end] = average;
    upper[end] = high;
    lower[end] = low;
    standardDeviation[end] = sd;
    percentB[end] = high === low ? 0.5 : (current - low) / (high - low);
    bandwidth[end] = average === 0 ? null : (high - low) / average;
  }
  return { middle, upper, lower, standardDeviation, percentB, bandwidth };
}

export function realizedVolatilityReference(closes: readonly number[]): number | null {
  if (closes.length < 2 || !closes.every((value) => Number.isFinite(value) && value > 0)) return null;
  let squaredReturns = 0;
  for (let i = 1; i < closes.length; i++) {
    const previous = closes[i - 1];
    const current = closes[i];
    if (previous === undefined || current === undefined) return null;
    squaredReturns += Math.log(current / previous) ** 2;
  }
  return Math.sqrt(squaredReturns);
}

export function rateOfChangeReference(values: readonly number[], period: number): number | null {
  if (!validPeriod(period) || values.length <= period || !values.every(Number.isFinite)) return null;
  const current = values[values.length - 1];
  const previous = values[values.length - period - 1];
  if (current === undefined || previous === undefined || previous === 0) return null;
  return (current - previous) / previous;
}

export function comparisonValues(primary: number | null, reference: number | null, epsilon: number): { absoluteError: number | null; relativeError: number | null } {
  if (!finite(primary) || !finite(reference)) return { absoluteError: null, relativeError: null };
  const absoluteError = Math.abs(primary - reference);
  return { absoluteError, relativeError: absoluteError / Math.max(Math.abs(reference), epsilon) };
}

export function hashValidationInput(value: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < value.length; i++) {
    hash ^= BigInt(value.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}