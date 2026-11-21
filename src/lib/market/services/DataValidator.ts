import type { Candle, Tick } from "../types";
import { validateCandle } from "../validation";

export interface PriceBounds {
  /** Sanity band for XAUUSD; anything outside is a feed error, not a market move. */
  min: number;
  max: number;
  maxSpread: number;
  /** Allowed provider clock lead over our clock. */
  maxFutureSkewMs: number;
}

export const XAUUSD_BOUNDS: PriceBounds = { min: 100, max: 100_000, maxSpread: 10, maxFutureSkewMs: 5_000 };

/** Pure record checks. Returns a list of human-readable problems; empty = valid. */
export const DataValidator = {
  validateTick(t: Tick, nowMs: number, bounds: PriceBounds = XAUUSD_BOUNDS): string[] {
    const issues: string[] = [];
    if (!Number.isFinite(t.time) || t.time <= 0) issues.push("invalid timestamp");
    else if (t.time > nowMs + bounds.maxFutureSkewMs) issues.push("timestamp in the future");
    if (!Number.isFinite(t.bid) || !Number.isFinite(t.ask)) {
      issues.push("non-finite price");
      return issues;
    }
    if (t.bid <= 0 || t.ask <= 0) issues.push("non-positive price");
    if (t.ask < t.bid) issues.push("ask below bid");
    if (t.ask - t.bid > bounds.maxSpread) issues.push("spread above limit");
    if (t.bid < bounds.min || t.ask > bounds.max) issues.push("price outside sanity band");
    return issues;
  },

  validateCandle(c: Candle, bounds: PriceBounds = XAUUSD_BOUNDS): string[] {
    const issues = validateCandle(c);
    if (issues.length === 0 && (c.low < bounds.min || c.high > bounds.max)) issues.push("price outside sanity band");
    return issues;
  },
};
