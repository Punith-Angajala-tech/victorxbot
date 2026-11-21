import type { Candle, Provenance } from "../market/types";
import type { AggregationAudit, CheckStatus, TimeframeIntegrity } from "./types";

function candleIssues(candle: Candle, intervalSec: number): string[] {
  const issues: string[] = [];
  const prices = [candle.open, candle.high, candle.low, candle.close];
  if (!Number.isFinite(candle.time) || !Number.isInteger(candle.time) || candle.time < 0) issues.push("invalid UTC open timestamp");
  if (prices.some((price) => !Number.isFinite(price))) issues.push("non-finite OHLC price");
  if (prices.some((price) => price <= 0)) issues.push("non-positive OHLC price");
  if (candle.high < Math.max(candle.open, candle.close, candle.low)) issues.push("high does not envelope open, close and low");
  if (candle.low > Math.min(candle.open, candle.close, candle.high)) issues.push("low does not envelope open, close and high");
  if (!Number.isFinite(candle.volume) || candle.volume < 0) issues.push("negative or non-finite provider volume");
  if (Number.isFinite(candle.time) && intervalSec > 0 && candle.time % intervalSec !== 0) issues.push("timestamp is not aligned to timeframe boundary");
  return issues;
}

/** Independent raw-input audit; invalid observations are counted, never repaired or filtered. */
export function auditCandleSeries(input: {
  candles: readonly Candle[];
  timeframe: string;
  source: string;
  provenance: Provenance;
  intervalSec: number;
  marketTradesContinuously: boolean;
}): TimeframeIntegrity {
  const { candles, timeframe, source, provenance, intervalSec, marketTradesContinuously } = input;
  let invalid = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  let missing = 0;
  const issues: string[] = [];
  let previousTime: number | null = null;
  for (const candle of candles) {
    const problems = candleIssues(candle, intervalSec);
    if (problems.length) invalid++;
    for (const problem of problems) issues.push(`${candle.time}: ${problem}`);
    if (previousTime !== null) {
      if (candle.time === previousTime) duplicates++;
      if (candle.time < previousTime) outOfOrder++;
      if (marketTradesContinuously && candle.time > previousTime + intervalSec && Number.isInteger(candle.time) && Number.isInteger(previousTime)) {
        missing += Math.max(0, Math.floor((candle.time - previousTime) / intervalSec) - 1);
      }
    }
    previousTime = candle.time;
  }
  if (duplicates) issues.push(`${duplicates} duplicate timestamp${duplicates === 1 ? "" : "s"}`);
  if (outOfOrder) issues.push(`${outOfOrder} out-of-order timestamp${outOfOrder === 1 ? "" : "s"}`);
  if (missing) issues.push(`${missing} missing bar${missing === 1 ? "" : "s"}; no values were filled`);
  if (!marketTradesContinuously && candles.length > 1) issues.push("Session-aware gap checks unavailable; market closures may explain timestamp gaps");
  if (candles.length > 0) issues.push("Volume is provider-reported; trade-volume semantics are not independently known");
  const status: CheckStatus = invalid || duplicates || outOfOrder ? "FAIL" : missing ? "WARNING" : candles.length ? "PASS" : "UNAVAILABLE";
  return { timeframe, source, provenance, received: candles.length, invalid, duplicates, outOfOrder, missing: marketTradesContinuously ? missing : null, issues, status };
}

function closeEnough(actual: number, expected: number, absTol: number, relTol: number): boolean {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false;
  const error = Math.abs(actual - expected);
  return error <= absTol || error / Math.max(Math.abs(expected), 1e-12) <= relTol;
}

/** Rebuild only complete, contiguous buckets from 1m inputs and compare their OHLCV independently. */
export function validateCandleAggregation(input: {
  source: readonly Candle[];
  aggregated: readonly Candle[];
  timeframe: string;
  intervalSec: number;
  absoluteTolerance: number;
  relativeTolerance: number;
}): AggregationAudit {
  const { source, aggregated, timeframe, intervalSec, absoluteTolerance, relativeTolerance } = input;
  const expectedBars = intervalSec / 60;
  if (!Number.isInteger(expectedBars) || expectedBars < 1) {
    return { timeframe, compared: 0, mismatches: 0, status: "UNAVAILABLE", detail: "Source interval cannot be independently derived" };
  }
  const buckets = new Map<number, Candle[]>();
  for (const candle of source) {
    const start = Math.floor(candle.time / intervalSec) * intervalSec;
    const group = buckets.get(start);
    if (group) group.push(candle);
    else buckets.set(start, [candle]);
  }
  const targetByTime = new Map(aggregated.map((candle) => [candle.time, candle]));
  let compared = 0;
  let mismatches = 0;
  for (const [start, rows] of buckets) {
    if (rows.length !== expectedBars) continue;
    const ordered = [...rows].sort((a, b) => a.time - b.time);
    const first = ordered[0];
    const last = ordered[ordered.length - 1];
    if (!first || !last) continue;
    const contiguous = ordered.every((row, index) => row.time === start + index * 60);
    const actual = targetByTime.get(start);
    if (!contiguous || !actual) continue;
    compared++;
    const expected = {
      open: first.open,
      high: Math.max(...ordered.map((row) => row.high)),
      low: Math.min(...ordered.map((row) => row.low)),
      close: last.close,
      volume: ordered.reduce((sum, row) => sum + row.volume, 0),
    };
    for (const key of ["open", "high", "low", "close", "volume"] as const) {
      if (!closeEnough(actual[key], expected[key], absoluteTolerance, relativeTolerance)) mismatches++;
    }
  }
  const status: CheckStatus = compared === 0 ? "UNAVAILABLE" : mismatches ? "FAIL" : "PASS";
  const detail = compared === 0
    ? "No complete matching source buckets were available"
    : `${mismatches} OHLCV field mismatch${mismatches === 1 ? "" : "es"} across ${compared} complete bucket${compared === 1 ? "" : "s"}`;
  return { timeframe, compared, mismatches, status, detail };
}