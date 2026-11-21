import type { Provenance } from "../market/types";

/** How current a data module is, judged from when it was last retrieved successfully. */
export type Freshness = "fresh" | "delayed" | "stale" | "unavailable";

export interface FreshnessRule {
  /** Up to this age the data counts as current. */
  freshMs: number;
  /** Up to this age it is delayed; beyond it, stale. */
  staleMs: number;
}

/** Common metadata every intelligence module exposes: source, retrieval time and freshness. */
export interface ModuleMeta {
  source: string;
  retrievedAt: number | null;
  freshness: Freshness;
  provenance: Provenance;
}

/** Metadata returned by every server-side feed fetch. */
export interface FeedMeta {
  /** When this response was produced. */
  fetchedAt: number;
  /** When the underlying data was last retrieved from the provider (older if served from cache). */
  dataAt: number | null;
  latencyMs: number | null;
  fromCache: boolean;
  /** True when a failed refresh fell back to an expired cache entry. */
  stale: boolean;
  error: string | null;
}

export function freshnessOf(retrievedAt: number | null, nowMs: number, rule: FreshnessRule): Freshness {
  if (retrievedAt === null || !Number.isFinite(retrievedAt)) return "unavailable";
  const age = Math.max(0, nowMs - retrievedAt);
  if (age <= rule.freshMs) return "fresh";
  if (age <= rule.staleMs) return "delayed";
  return "stale";
}

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  fresh: "Fresh",
  delayed: "Delayed",
  stale: "Stale",
  unavailable: "Unavailable",
};

/** Freshness thresholds per module. Daily official data is end-of-day, so its window is days, not minutes. */
export const FRESHNESS_RULES = {
  news: { freshMs: 10 * 60_000, staleMs: 45 * 60_000 },
  calendar: { freshMs: 45 * 60_000, staleMs: 6 * 3_600_000 },
  macroDaily: { freshMs: 2 * 3_600_000, staleMs: 24 * 3_600_000 },
} satisfies Record<string, FreshnessRule>;
