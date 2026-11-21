import { mid, type Tick } from "../market/types";
import type { EngineConfig } from "./config";

export interface TickWindow {
  start: number;
  end: number;
  ticks: number;
  up: number;
  down: number;
  flat: number;
  /** (up − down) / (up + down); 0 when there were no price changes. */
  imbalance: number;
  /** Price-changing ticks per second. */
  velocity: number;
}

export interface TickAnalysis {
  available: boolean;
  reason: string | null;
  windowMs: number;
  windows: TickWindow[];
  latest: TickWindow | null;
  /** Imbalance across all windows combined. */
  aggregateImbalance: number | null;
  directionalTicks: number;
  note: string;
}

/** Directional tick imbalance. Zero denominator (no up or down ticks) returns 0, never NaN. */
export function tickImbalance(up: number, down: number): number {
  const d = up + down;
  return d === 0 ? 0 : (up - down) / d;
}

/** Up/down/flat counts by comparing each tick's mid with the previous tick's mid. */
export function classifyTickMoves(ticks: Tick[], previous: Tick | null = null) {
  let up = 0;
  let down = 0;
  let flat = 0;
  let prev = previous;
  for (const t of ticks) {
    if (prev) {
      const d = mid(t) - mid(prev);
      if (d > 0) up++;
      else if (d < 0) down++;
      else flat++;
    }
    prev = t;
  }
  return { up, down, flat };
}

/** Rolling fixed-length windows ending at `nowMs`. Ticks must be time-ordered. */
export function tickWindows(ticks: Tick[], nowMs: number, windowMs: number, count: number): TickWindow[] {
  const out: TickWindow[] = [];
  for (let w = count - 1; w >= 0; w--) {
    const end = nowMs - w * windowMs;
    const start = end - windowMs;
    let firstIdx = -1;
    const inWin: Tick[] = [];
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i]!;
      if (t.time > start && t.time <= end) {
        if (firstIdx < 0) firstIdx = i;
        inWin.push(t);
      }
    }
    const prev = firstIdx > 0 ? ticks[firstIdx - 1]! : null;
    const { up, down, flat } = classifyTickMoves(inWin, prev);
    out.push({ start, end, ticks: inWin.length, up, down, flat, imbalance: tickImbalance(up, down), velocity: (up + down) / (windowMs / 1000) });
  }
  return out;
}

export function analyzeTicks(ticks: Tick[], nowMs: number, tickAgeMs: number | null, cfg: EngineConfig): TickAnalysis {
  const t = cfg.tick;
  const note = "Quote-update counts from a single venue — not centralised order flow or traded volume.";
  const base: TickAnalysis = { available: false, reason: null, windowMs: t.windowMs, windows: [], latest: null, aggregateImbalance: null, directionalTicks: 0, note };
  if (ticks.length === 0) return { ...base, reason: "No tick data" };
  if (tickAgeMs === null || tickAgeMs > cfg.maxTickAgeMs) return { ...base, reason: "Tick stream stale" };
  const windows = tickWindows(ticks, nowMs, t.windowMs, t.windows);
  const latest = windows.at(-1)!;
  if (latest.ticks < t.minTicksPerWindow) return { ...base, windows, latest, reason: `Only ${latest.ticks} ticks in the last ${t.windowMs / 1000}s (need ${t.minTicksPerWindow})` };
  const up = windows.reduce((a, w) => a + w.up, 0);
  const down = windows.reduce((a, w) => a + w.down, 0);
  return { ...base, available: true, windows, latest, aggregateImbalance: tickImbalance(up, down), directionalTicks: up + down };
}
