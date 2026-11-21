import { freshnessOf, type Freshness, type FreshnessRule } from "./types";

export type ProviderStatus = "operational" | "degraded" | "down" | "unconfigured" | "checking";

export interface ProviderProbe {
  id: string;
  name: string;
  role: string;
  /** False when the provider needs a credential that is not set. */
  configured: boolean;
  /** Query still in flight with no result yet. */
  pending: boolean;
  /** When data was last retrieved from the provider. */
  dataAt: number | null;
  error: string | null;
  latencyMs: number | null;
  fromCache: boolean;
  stale: boolean;
  rule: FreshnessRule;
}

export interface ProviderHealth {
  id: string;
  name: string;
  role: string;
  status: ProviderStatus;
  freshness: Freshness;
  detail: string;
  dataAt: number | null;
  latencyMs: number | null;
}

export const SLOW_RESPONSE_MS = 5000;

export function assessProvider(p: ProviderProbe, nowMs: number): ProviderHealth {
  const freshness = freshnessOf(p.dataAt, nowMs, p.rule);
  const base = { id: p.id, name: p.name, role: p.role, freshness, dataAt: p.dataAt, latencyMs: p.latencyMs };
  if (!p.configured) return { ...base, status: "unconfigured", detail: "Credential not configured" };
  if (p.pending && p.dataAt === null) return { ...base, status: "checking", detail: "Connecting…" };
  if (p.dataAt === null) return { ...base, status: "down", detail: p.error ?? "No data received" };
  if (p.stale || p.error) return { ...base, status: "degraded", detail: p.error ?? "Serving cached data" };
  if (freshness === "stale") return { ...base, status: "degraded", detail: "Data older than expected" };
  if (p.latencyMs !== null && p.latencyMs > SLOW_RESPONSE_MS) return { ...base, status: "degraded", detail: `Slow response (${(p.latencyMs / 1000).toFixed(1)} s)` };
  return { ...base, status: "operational", detail: p.fromCache ? "OK · served from cache" : "OK" };
}
