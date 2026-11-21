import type { Provenance } from "./market/types";

export type Impact = "high" | "medium" | "low";

export interface EconomicEvent {
  id: string;
  name: string;
  currency: string;
  time: number;
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  impact: Impact;
  provenance: Provenance;
}

const HOUR = 3_600_000;

/**
 * Sample schedule for exercising the calendar UI and news-proximity logic.
 * Times are generated relative to `nowMs`; these are NOT real releases.
 */
export function buildSampleCalendar(nowMs: number): EconomicEvent[] {
  const base = Math.ceil(nowMs / HOUR) * HOUR;
  const ev = (id: string, name: string, currency: string, offsetH: number, impact: Impact, previous: string | null, forecast: string | null, actual: string | null = null): EconomicEvent => ({
    id,
    name,
    currency,
    time: base + offsetH * HOUR,
    previous,
    forecast,
    actual,
    impact,
    provenance: "sample",
  });
  return [
    ev("s1", "Existing Home Sales", "USD", -2, "low", "4.06M", "4.10M", "4.02M"),
    ev("s2", "CPI m/m", "USD", 2.5, "high", "0.3%", "0.2%"),
    ev("s3", "FOMC Member Speaks", "USD", 4, "medium", null, null),
    ev("s4", "Initial Jobless Claims", "USD", 26, "medium", "221K", "225K"),
    ev("s5", "ECB President Speaks", "EUR", 28, "high", null, null),
    ev("s6", "Core PCE Price Index m/m", "USD", 50, "high", "0.2%", "0.3%"),
  ];
}

export function nearestHighImpact(events: EconomicEvent[], nowMs: number): { event: EconomicEvent; msTo: number } | null {
  let best: { event: EconomicEvent; msTo: number } | null = null;
  for (const e of events) {
    if (e.impact !== "high") continue;
    const msTo = e.time - nowMs;
    if (msTo < -30 * 60 * 1000) continue;
    if (!best || Math.abs(msTo) < Math.abs(best.msTo)) best = { event: e, msTo };
  }
  return best;
}
