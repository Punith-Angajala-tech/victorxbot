import type { VolatilityClass } from "./analysis/algorithms";

export interface HealthInput {
  nowMs: number;
  cooldownMs: number;
  lastAnalysisAt: number | null;
  lastAnalysisComplete: boolean;
  dataAgeMs: number | null;
  maxDataAgeMs: number;
  /** Signed ms to the nearest high-impact event (negative = just released). */
  msToHighImpactEvent: number | null;
  newsBufferMs: number;
  volatility: VolatilityClass | null;
}

export interface HealthCheck {
  id: "cooldown" | "previous" | "freshness" | "news" | "volatility";
  label: string;
  ok: boolean;
  detail: string;
}

export interface HealthState {
  ready: boolean;
  checks: HealthCheck[];
  nextEligibleAt: number | null;
  cooldownRemainingMs: number;
}

/**
 * Readiness for the next analysis. Every check must pass; the cooldown alone never
 * makes conditions suitable.
 */
export function evaluateHealth(i: HealthInput): HealthState {
  const nextEligibleAt = i.lastAnalysisAt === null ? null : i.lastAnalysisAt + i.cooldownMs;
  const cooldownRemainingMs = nextEligibleAt === null ? 0 : Math.max(0, nextEligibleAt - i.nowMs);
  const newsBlocked = i.msToHighImpactEvent !== null && Math.abs(i.msToHighImpactEvent) <= i.newsBufferMs;
  const fresh = i.dataAgeMs !== null && i.dataAgeMs <= i.maxDataAgeMs;
  const volOk = i.volatility !== null && i.volatility !== "extreme";

  const checks: HealthCheck[] = [
    {
      id: "cooldown",
      label: "Cooldown elapsed",
      ok: cooldownRemainingMs === 0,
      detail: cooldownRemainingMs === 0 ? "Eligible" : "Cooling down",
    },
    {
      id: "previous",
      label: "Previous analysis complete",
      ok: i.lastAnalysisComplete,
      detail: i.lastAnalysisComplete ? "Complete" : "In progress",
    },
    {
      id: "freshness",
      label: "Market data fresh",
      ok: fresh,
      detail: i.dataAgeMs === null ? "No data" : fresh ? "Within limit" : "Stale feed",
    },
    {
      id: "news",
      label: "Clear of high-impact news",
      ok: !newsBlocked,
      detail: newsBlocked ? "Event inside buffer" : "No event in buffer",
    },
    {
      id: "volatility",
      label: "Volatility within limits",
      ok: volOk,
      detail: i.volatility === null ? "Unknown" : i.volatility,
    },
  ];

  return { ready: checks.every((c) => c.ok), checks, nextEligibleAt, cooldownRemainingMs };
}
