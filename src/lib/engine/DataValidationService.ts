import { getMarketHours } from "../session";
import { validateCandle } from "../market/validation";
import { mid, type Candle, type Provenance } from "../market/types";
import type { EngineConfig } from "./config";
import { completedOnly } from "./timeframes";
import { TF_SECONDS, TIMEFRAMES, type EngineInput, type Timeframe, type TimeframeInput } from "./types";

export type TimeframeStatus = "OK" | "DEGRADED" | "INSUFFICIENT" | "UNAVAILABLE";

export interface TimeframeQuality {
  timeframe: Timeframe;
  provenance: Provenance;
  source: string;
  aggregated: boolean;
  received: number;
  /** Validated, de-duplicated, ordered, completed bars — the only bars analysis may use. */
  candles: Candle[];
  formingExcluded: number;
  invalid: number;
  duplicates: number;
  outOfOrder: number;
  missing: number;
  lastClosedAtMs: number | null;
  lagMs: number | null;
  synchronized: boolean;
  minBars: number;
  sufficient: boolean;
  required: boolean;
  status: TimeframeStatus;
  issues: string[];
  /** 0–1. */
  quality: number;
  error: string | null;
}

export interface FeedQuality {
  tickAgeMs: number | null;
  fresh: boolean;
  spread: number | null;
  spreadValid: boolean;
  reference: number | null;
  connected: boolean;
  tickCount: number;
}

export interface DataReport {
  timeframes: Record<Timeframe, TimeframeQuality>;
  feed: FeedQuality;
  /** Integrity failures that forbid any signal. */
  critical: string[];
  /** Required timeframes without enough completed history. */
  insufficient: Timeframe[];
  warnings: string[];
  /** 0–100, mean quality of required inputs. */
  qualityScore: number;
}

/** Validate one timeframe: OHLC sanity, duplicates, ordering, missing bars, completion and sync. */
export function validateTimeframe(input: TimeframeInput, nowMs: number, cfg: EngineConfig, spotHours: boolean): TimeframeQuality {
  const tf = input.timeframe;
  const interval = TF_SECONDS[tf];
  const required = cfg.requiredTimeframes.includes(tf);
  const minBars = cfg.minBars[tf];
  let invalid = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  const clean: Candle[] = [];
  for (const c of input.candles) {
    if (validateCandle(c).length) {
      invalid++;
      continue;
    }
    const last = clean.at(-1);
    if (last && c.time === last.time) {
      duplicates++;
      continue;
    }
    if (last && c.time < last.time) {
      outOfOrder++;
      continue;
    }
    if (c.time % interval !== 0) {
      invalid++;
      continue;
    }
    clean.push(c);
  }
  const candles = completedOnly(clean, tf, nowMs);
  const formingExcluded = clean.length - candles.length;

  let missing = 0;
  for (let i = 1; i < candles.length; i++) {
    for (let t = candles[i - 1]!.time + interval; t < candles[i]!.time; t += interval) {
      if (!spotHours || getMarketHours(t * 1000).open) missing++;
    }
  }

  const last = candles.at(-1);
  const lastClosedAtMs = last ? (last.time + interval) * 1000 : null;
  const lagMs = lastClosedAtMs === null ? null : Math.max(0, nowMs - lastClosedAtMs);
  // Bars only form while the market trades, so a lag across a closed spot market is expected.
  const marketClosed = spotHours && !getMarketHours(nowMs).open;
  const synchronized = lagMs !== null && (lagMs <= cfg.maxLagIntervals * interval * 1000 || marketClosed);
  const sufficient = candles.length >= minBars;

  const issues: string[] = [];
  if (input.error) issues.push(`Provider error: ${input.error}`);
  if (invalid) issues.push(`${invalid} invalid bar${invalid > 1 ? "s" : ""} excluded`);
  if (duplicates) issues.push(`${duplicates} duplicate bar${duplicates > 1 ? "s" : ""} removed`);
  if (outOfOrder) issues.push(`${outOfOrder} out-of-order bar${outOfOrder > 1 ? "s" : ""} rejected`);
  if (missing) issues.push(`${missing} missing bar${missing > 1 ? "s" : ""} (not filled)`);
  if (!sufficient) issues.push(`${candles.length}/${minBars} completed bars`);
  if (lagMs !== null && !synchronized) issues.push(`last bar closed ${Math.round(lagMs / 1000)}s ago — out of sync`);

  const status: TimeframeStatus = candles.length === 0 ? "UNAVAILABLE" : !sufficient ? "INSUFFICIENT" : !synchronized || invalid + duplicates + outOfOrder + missing > 0 ? "DEGRADED" : "OK";
  const defects = (invalid + duplicates + outOfOrder + missing) / Math.max(1, input.candles.length);
  const quality = status === "UNAVAILABLE" ? 0 : status === "INSUFFICIENT" ? 0.4 * Math.min(1, candles.length / minBars) : Math.max(0.5, 1 - defects * 5) * (synchronized ? 1 : 0.5);

  return {
    timeframe: tf,
    provenance: input.provenance,
    source: input.source,
    aggregated: !!input.aggregated,
    received: input.candles.length,
    candles,
    formingExcluded,
    invalid,
    duplicates,
    outOfOrder,
    missing,
    lastClosedAtMs,
    lagMs,
    synchronized,
    minBars,
    sufficient,
    required,
    status,
    issues,
    quality,
    error: input.error,
  };
}

export function validateFeed(input: EngineInput, cfg: EngineConfig): FeedQuality {
  const t = input.lastTick;
  const tickAgeMs = input.lastTickAt === null ? null : Math.max(0, input.nowMs - input.lastTickAt);
  const spread = t ? t.ask - t.bid : null;
  const spreadValid = spread !== null && Number.isFinite(spread) && spread >= 0;
  return {
    tickAgeMs,
    fresh: tickAgeMs !== null && tickAgeMs <= cfg.maxTickAgeMs,
    spread,
    spreadValid,
    reference: t && spreadValid ? mid(t) : null,
    connected: input.feedConnected,
    tickCount: input.ticks.length,
  };
}

/** Full data-integrity report. Spot-hours gap rules apply only to instruments that follow spot gold hours. */
export function buildDataReport(input: EngineInput, cfg: EngineConfig): DataReport {
  const spotHours = input.dataInstrument === "XAUUSD";
  const timeframes = {} as Record<Timeframe, TimeframeQuality>;
  for (const tf of TIMEFRAMES) timeframes[tf] = validateTimeframe(input.timeframes[tf], input.nowMs, cfg, spotHours);
  const feed = validateFeed(input, cfg);

  const critical: string[] = [];
  const warnings: string[] = [];
  if (!feed.connected) critical.push("Price feed not connected");
  if (!feed.fresh) critical.push(feed.tickAgeMs === null ? "No ticks received" : `Feed stale — last tick ${(feed.tickAgeMs / 1000).toFixed(1)}s ago`);
  if (!feed.spreadValid) critical.push("Spread unavailable or invalid");
  const insufficient: Timeframe[] = [];
  for (const tf of cfg.requiredTimeframes) {
    const q = timeframes[tf];
    if (!q.sufficient) insufficient.push(tf);
    if (q.candles.length && !q.synchronized) critical.push(`${tf} bars out of sync (last close ${Math.round((q.lagMs ?? 0) / 1000)}s ago)`);
    if (q.outOfOrder) warnings.push(`${tf}: ${q.outOfOrder} out-of-order bars rejected`);
    if (q.invalid) warnings.push(`${tf}: ${q.invalid} invalid bars excluded`);
    if (q.missing) warnings.push(`${tf}: ${q.missing} missing bars`);
    if (q.error && q.candles.length === 0) critical.push(`${tf} provider error: ${q.error}`);
  }
  const parts = cfg.requiredTimeframes.map((tf) => timeframes[tf].quality);
  parts.push(feed.fresh && feed.spreadValid ? 1 : 0);
  const qualityScore = Math.round((100 * parts.reduce((a, b) => a + b, 0)) / parts.length);
  return { timeframes, feed, critical, insufficient, warnings, qualityScore };
}
