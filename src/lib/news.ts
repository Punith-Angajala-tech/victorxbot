import type { Provenance } from "./market/types";

export interface NewsItem {
  id: string;
  headline: string;
  category: string;
  minutesAgo: number;
  /** −1 (gold-negative) … +1 (gold-positive) */
  sentiment: number;
  provenance: Provenance;
}

/** Placeholder items that show how the Finnhub feed will render. Not real headlines. */
export const SAMPLE_NEWS: NewsItem[] = [
  { id: "n1", headline: "Example layout: US dollar headline would appear here", category: "FX", minutesAgo: 12, sentiment: -0.3, provenance: "sample" },
  { id: "n2", headline: "Example layout: Treasury yield commentary would appear here", category: "Rates", minutesAgo: 38, sentiment: 0.2, provenance: "sample" },
  { id: "n3", headline: "Example layout: central-bank speaker summary would appear here", category: "Central banks", minutesAgo: 75, sentiment: 0.4, provenance: "sample" },
];

export function aggregateSentiment(items: NewsItem[]): number {
  if (items.length === 0) return 0;
  // Recency-weighted mean: half-life of one hour.
  let w = 0;
  let s = 0;
  for (const it of items) {
    const weight = Math.pow(0.5, it.minutesAgo / 60);
    w += weight;
    s += weight * it.sentiment;
  }
  return s / w;
}
