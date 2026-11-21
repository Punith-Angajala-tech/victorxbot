import type { Tick } from "../types";
import { DataValidator, XAUUSD_BOUNDS, type PriceBounds } from "./DataValidator";

export type TickRejection = "invalid" | "duplicate" | "out-of-order";

export type TickResult = { ok: true; tick: Tick } | { ok: false; reason: TickRejection; detail: string };

export interface TickStats {
  received: number;
  accepted: number;
  invalid: number;
  duplicate: number;
  outOfOrder: number;
}

const key = (t: Tick) => `${t.time}|${t.bid}|${t.ask}`;

/**
 * Gatekeeper for the tick stream: validates, drops exact duplicates (within a recent
 * window) and rejects ticks older than the last accepted one. Equal timestamps with
 * different quotes are accepted — several quotes can share a millisecond.
 */
export class TickProcessor {
  private last: Tick | null = null;
  private recent: string[] = [];
  private recentSet = new Set<string>();
  readonly stats: TickStats = { received: 0, accepted: 0, invalid: 0, duplicate: 0, outOfOrder: 0 };

  constructor(
    private bounds: PriceBounds = XAUUSD_BOUNDS,
    private window = 64,
  ) {}

  process(tick: Tick, nowMs: number): TickResult {
    this.stats.received++;
    const issues = DataValidator.validateTick(tick, nowMs, this.bounds);
    if (issues.length) {
      this.stats.invalid++;
      return { ok: false, reason: "invalid", detail: issues.join(", ") };
    }
    const k = key(tick);
    if (this.recentSet.has(k)) {
      this.stats.duplicate++;
      return { ok: false, reason: "duplicate", detail: "identical tick already processed" };
    }
    if (this.last && tick.time < this.last.time) {
      this.stats.outOfOrder++;
      return { ok: false, reason: "out-of-order", detail: `${this.last.time - tick.time} ms behind last tick` };
    }
    this.remember(k);
    this.last = tick;
    this.stats.accepted++;
    return { ok: true, tick };
  }

  get lastTick(): Tick | null {
    return this.last;
  }

  private remember(k: string) {
    this.recent.push(k);
    this.recentSet.add(k);
    if (this.recent.length > this.window) this.recentSet.delete(this.recent.shift()!);
  }
}
