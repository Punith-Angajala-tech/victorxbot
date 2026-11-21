import type { RawHeadline } from "../market/providers/finnhub";
import type { Provenance } from "../market/types";
import { readSentiment, type SentimentReading } from "./GoldSentimentService";
import { classifyTopics, TOPIC_LABEL, type NewsTopic } from "./NewsClassificationService";
import { dedupeHeadlines, validateHeadlines, type NewsValidationReport } from "./NewsDeduplicationService";

export interface AnalyzedNews {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string | null;
  publishedAt: number;
  topics: NewsTopic[];
  reading: SentimentReading;
  provenance: Provenance;
}

export interface NewsPipelineResult {
  items: AnalyzedNews[];
  report: NewsValidationReport & { irrelevant: number; tooOld: number };
}

/**
 * Provider headlines → validation → deduplication → relevance/topic classification → sentiment.
 * Irrelevant and out-of-window headlines are dropped (and counted), never scored.
 */
export function processNews(raw: RawHeadline[], nowMs: number, opts: { maxAgeMs?: number; limit?: number } = {}): NewsPipelineResult {
  const maxAge = opts.maxAgeMs ?? 24 * 3_600_000;
  const valid = validateHeadlines(raw, nowMs);
  const { items: unique, removed } = dedupeHeadlines(valid.items);
  let irrelevant = 0;
  let tooOld = 0;
  const items: AnalyzedNews[] = [];
  for (const h of unique) {
    if (nowMs - h.publishedAt > maxAge) {
      tooOld++;
      continue;
    }
    const topics = classifyTopics(`${h.headline} ${h.summary}`);
    if (topics.length === 0) {
      irrelevant++;
      continue;
    }
    if (items.length >= (opts.limit ?? 40)) continue;
    items.push({
      id: h.id,
      headline: h.headline,
      summary: h.summary,
      source: h.source,
      url: h.url,
      publishedAt: h.publishedAt,
      topics,
      reading: readSentiment(h.headline, h.summary, topics.map((t) => TOPIC_LABEL[t])),
      provenance: "live",
    });
  }
  return { items, report: { ...valid.report, duplicates: removed, accepted: items.length, irrelevant, tooOld } };
}
