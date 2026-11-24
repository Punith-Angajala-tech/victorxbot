/** MarketTickerService (pure): builds ticker items only from configured providers' real data. */
import type { Freshness } from "@/lib/intel/types";

export interface TickerItem {
  id: string;
  label: string;
  value: number;
  decimals: number;
  unit: string;
  change: number | null;
  changePct: number | null;
  changeLabel: string;
  at: number;
  source: string;
  status: Freshness;
  note: string | null;
}

export interface TickerInputs {
  now: number;
  maxLiveAgeMs: number;
  feed: { instrument: string; price: number | null; lastUpdateMs: number | null; simulated: boolean; source: string; oldest: { time: number; open: number } | null } | null;
  usd: { rows: Array<{ date: number; value: number }>; stale: boolean } | null;
  yields: { rows: Array<{ date: number; y2: number | null; y10: number | null }>; stale: boolean } | null;
}

const DAY = 86_400_000;

function dailyStatus(date: number, now: number, providerStale: boolean): Freshness {
  if (providerStale) return "stale";
  return now - date > 4 * DAY ? "stale" : "delayed";
}

function hoursLabel(ms: number): string {
  const h = ms / 3_600_000;
  return h >= 23.5 ? "24h" : `${h.toFixed(h < 10 ? 1 : 0)}h`;
}

export function buildTickerItems(input: TickerInputs): TickerItem[] {
  const items: TickerItem[] = [];
  const f = input.feed;
  if (f && f.price !== null && f.lastUpdateMs !== null) {
    const age = input.now - f.lastUpdateMs;
    const ref = f.oldest;
    const change = ref ? f.price - ref.open : null;
    items.push({
      id: "paxg",
      label: f.instrument,
      value: f.price,
      decimals: 2,
      unit: "USDT",
      change,
      changePct: ref && change !== null && ref.open > 0 ? (change / ref.open) * 100 : null,
      changeLabel: ref ? `vs ${hoursLabel(input.now - ref.time)} ago` : "change unavailable",
      at: f.lastUpdateMs,
      source: f.source,
      status: f.simulated ? "unavailable" : age <= input.maxLiveAgeMs ? "fresh" : "stale",
      note: f.simulated ? "SIMULATED — not a market price" : "Gold-backed token proxy, not spot XAUUSD",
    });
  }
  const usd = input.usd?.rows ?? [];
  const lastUsd = usd.at(-1);
  if (lastUsd) {
    const prev = usd.at(-2);
    items.push({
      id: "usd-index",
      label: "USD index (ECB approx.)",
      value: lastUsd.value,
      decimals: 2,
      unit: "",
      change: prev ? lastUsd.value - prev.value : null,
      changePct: prev ? ((lastUsd.value - prev.value) / prev.value) * 100 : null,
      changeLabel: prev ? "vs prior fix" : "change unavailable",
      at: lastUsd.date,
      source: "ECB reference rates",
      status: dailyStatus(lastUsd.date, input.now, input.usd?.stale ?? false),
      note: "ECB reference · delayed/daily · computed DXY approximation",
    });
  }
  const ys = input.yields?.rows ?? [];
  for (const key of ["y10", "y2"] as const) {
    const withValue = ys.filter((row) => row[key] !== null);
    const last = withValue.at(-1);
    if (!last || last[key] === null) continue;
    const prev = withValue.at(-2);
    const value = last[key] as number;
    const prevValue = prev ? (prev[key] as number) : null;
    items.push({
      id: `us-${key}`,
      label: key === "y10" ? "US 10Y yield" : "US 2Y yield",
      value,
      decimals: 2,
      unit: "%",
      change: prevValue !== null ? value - prevValue : null,
      changePct: null,
      changeLabel: prevValue !== null ? "vs prior day (pp)" : "change unavailable",
      at: last.date,
      source: "US Treasury",
      status: dailyStatus(last.date, input.now, input.yields?.stale ?? false),
      note: "Daily close · delayed",
    });
  }
  return items;
}
