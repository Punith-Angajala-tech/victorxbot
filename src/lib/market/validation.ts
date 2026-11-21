import type { Candle, Tick } from "./types";

export interface CandleIssue {
  time: number;
  issue: string;
}

/** Structural sanity of one bar: finite, positive, and high/low envelope the body. */
export function validateCandle(c: Candle): string[] {
  const issues: string[] = [];
  const values = [c.open, c.high, c.low, c.close];
  if (!values.every(Number.isFinite)) issues.push("non-finite price");
  if (values.some((v) => v <= 0)) issues.push("non-positive price");
  if (c.high < Math.max(c.open, c.close)) issues.push("high below body");
  if (c.low > Math.min(c.open, c.close)) issues.push("low above body");
  if (c.high < c.low) issues.push("high below low");
  if (!Number.isFinite(c.volume) || c.volume < 0) issues.push("invalid volume");
  return issues;
}

export function validateCandles(candles: Candle[]): CandleIssue[] {
  const out: CandleIssue[] = [];
  let prevTime = -Infinity;
  for (const c of candles) {
    for (const issue of validateCandle(c)) out.push({ time: c.time, issue });
    if (c.time <= prevTime) out.push({ time: c.time, issue: "timestamp not increasing" });
    prevTime = c.time;
  }
  return out;
}

export interface DataGap {
  from: number;
  to: number;
  missingBars: number;
}

/** Missing-bar detection: any step larger than one interval is a gap. */
export function detectGaps(candles: Candle[], intervalSec: number): DataGap[] {
  const gaps: DataGap[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!;
    const cur = candles[i]!;
    const step = cur.time - prev.time;
    if (step > intervalSec) {
      gaps.push({ from: prev.time, to: cur.time, missingBars: Math.round(step / intervalSec) - 1 });
    }
  }
  return gaps;
}

/** Drops ticks that repeat the previous tick's timestamp and quote exactly. */
export function filterDuplicateTicks(
  ticks: Tick[],
  previous: Tick | null = null,
): { kept: Tick[]; removed: number } {
  const kept: Tick[] = [];
  let last = previous;
  let removed = 0;
  for (const t of ticks) {
    if (last && last.time === t.time && last.bid === t.bid && last.ask === t.ask) {
      removed++;
      continue;
    }
    kept.push(t);
    last = t;
  }
  return { kept, removed };
}

export type Freshness = "fresh" | "stale" | "no-data";

export function dataFreshness(lastUpdateMs: number | null, nowMs: number, maxAgeMs: number): Freshness {
  if (lastUpdateMs === null) return "no-data";
  return nowMs - lastUpdateMs <= maxAgeMs ? "fresh" : "stale";
}

/**
 * Missing bars between consecutive candles. When `isExpectedOpen` is given, only bars
 * that fall inside expected trading hours count (weekends are not "missing").
 */
export function countMissingBars(candles: Candle[], intervalSec: number, isExpectedOpen?: (ms: number) => boolean): number {
  let missing = 0;
  for (const gap of detectGaps(candles, intervalSec)) {
    if (!isExpectedOpen) {
      missing += gap.missingBars;
      continue;
    }
    for (let t = gap.from + intervalSec; t < gap.to; t += intervalSec) if (isExpectedOpen(t * 1000)) missing++;
  }
  return missing;
}
