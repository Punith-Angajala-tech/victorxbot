import type { RawHeadline } from "../market/providers/finnhub";

export interface NewsValidationReport {
  received: number;
  missingSource: number;
  invalidTimestamp: number;
  missingLink: number;
  duplicates: number;
  accepted: number;
}

const MISSING_SOURCES = new Set(["", "unknown", "n/a"]);

/**
 * Drop headlines without a publisher or with a timestamp in the future (beyond clock skew).
 * Missing links are kept — the headline is still attributable — but counted.
 */
export function validateHeadlines(raw: RawHeadline[], nowMs: number, skewMs = 5 * 60_000): { items: RawHeadline[]; report: Omit<NewsValidationReport, "duplicates" | "accepted"> } {
  const report = { received: raw.length, missingSource: 0, invalidTimestamp: 0, missingLink: 0 };
  const items: RawHeadline[] = [];
  for (const h of raw) {
    if (MISSING_SOURCES.has(h.source.trim().toLowerCase())) {
      report.missingSource++;
      continue;
    }
    if (!Number.isFinite(h.publishedAt) || h.publishedAt <= 0 || h.publishedAt > nowMs + skewMs) {
      report.invalidTimestamp++;
      continue;
    }
    if (!h.url) report.missingLink++;
    items.push(h);
  }
  return { items, report };
}

const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "are", "was", "its", "into", "after", "over", "amid", "says", "said"]);

export function headlineTokens(headline: string): Set<string> {
  return new Set(
    headline
      .toLowerCase()
      .replace(/[^a-z0-9%$ ]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOP.has(t)),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

const normalizeUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();

/**
 * Remove repeats by provider id, canonical URL, and near-identical headlines (token Jaccard ≥ threshold),
 * keeping the earliest-published copy so the original source is credited.
 */
export function dedupeHeadlines(items: RawHeadline[], threshold = 0.8): { items: RawHeadline[]; removed: number } {
  const ids = new Set<string>();
  const urls = new Set<string>();
  const kept: { h: RawHeadline; tokens: Set<string> }[] = [];
  let removed = 0;
  for (const h of [...items].sort((a, b) => a.publishedAt - b.publishedAt)) {
    const url = h.url ? normalizeUrl(h.url) : null;
    const tokens = headlineTokens(h.headline);
    if (ids.has(h.id) || (url && urls.has(url)) || kept.some((k) => jaccard(k.tokens, tokens) >= threshold)) {
      removed++;
      continue;
    }
    ids.add(h.id);
    if (url) urls.add(url);
    kept.push({ h, tokens });
  }
  return { items: kept.map((k) => k.h).sort((a, b) => b.publishedAt - a.publishedAt), removed };
}
