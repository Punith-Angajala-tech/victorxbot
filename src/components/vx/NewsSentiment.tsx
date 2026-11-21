import { AlertTriangle, ExternalLink, Newspaper } from "lucide-react";
import { useState } from "react";
import { FreshnessBadge, ProvenanceBadge, Tag } from "./Badges";
import { FilterChips } from "./FilterChips";
import { SENTIMENT_TONE } from "./GoldSentimentOverview";
import { Panel, Skeleton } from "./Panel";
import type { NewsPipelineResult } from "@/lib/intel/FinancialNewsService";
import { SENTIMENT_LABEL } from "@/lib/intel/GoldSentimentService";
import { filterByTopic, NEWS_FILTERS, TOPIC_LABEL, type NewsFilter } from "@/lib/intel/NewsClassificationService";
import type { Freshness } from "@/lib/intel/types";
import { formatIST } from "@/lib/session";

const ago = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
};

export function NewsSentiment({
  now,
  pipeline,
  pending,
  error,
  freshness,
  retrievedAt,
}: {
  now: number | null;
  pipeline: NewsPipelineResult | null;
  pending: boolean;
  error: string | null;
  freshness: Freshness;
  retrievedAt: number | null;
}) {
  const [filter, setFilter] = useState<NewsFilter>("all");
  const items = pipeline ? filterByTopic(pipeline.items, filter) : null;
  const r = pipeline?.report;

  return (
    <Panel
      title="Latest financial news"
      icon={Newspaper}
      action={
        pipeline && pipeline.items.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <FreshnessBadge freshness={freshness} />
            <ProvenanceBadge provenance="live" />
          </div>
        ) : null
      }
    >
      {pending || now === null ? (
        <Skeleton className="h-56" />
      ) : error && !pipeline?.items.length ? (
        <div className="flex items-start gap-2 rounded-xl bg-bear/10 px-3 py-2 text-[11px] text-bear">
          <AlertTriangle className="mt-px size-3.5 shrink-0" /> {error} — no headlines substituted.
        </div>
      ) : (
        <div className="space-y-3">
          <FilterChips
            label="Filter news"
            value={filter}
            onChange={setFilter}
            options={NEWS_FILTERS.map((f) => ({ ...f, count: pipeline ? filterByTopic(pipeline.items, f.value).length : undefined }))}
          />
          {items && items.length > 0 ? (
            <ul className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
              {items.map((n) => (
                <li key={n.id} className="border-t border-border pt-3 first:border-0 first:pt-0">
                  {n.url ? (
                    <a href={n.url} target="_blank" rel="noopener noreferrer" className="group inline text-xs leading-snug font-medium hover:underline">
                      {n.headline}
                      <ExternalLink className="ml-1 inline size-3 text-muted-foreground opacity-60 group-hover:opacity-100" />
                    </a>
                  ) : (
                    <p className="text-xs leading-snug font-medium">{n.headline}</p>
                  )}
                  <p className="num mt-1 text-[10px] text-muted-foreground">
                    {n.source} · {formatIST(n.publishedAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST · {ago(now - n.publishedAt)} ·{" "}
                    {n.topics.map((t) => TOPIC_LABEL[t]).join(", ")}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Tag tone={SENTIMENT_TONE[n.reading.sentiment]}>{SENTIMENT_LABEL[n.reading.sentiment]}</Tag>
                    {n.reading.confidence !== null && <span className="num text-[10px] text-muted-foreground">{n.reading.confidence}% confidence</span>}
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{n.reading.explanation}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No headlines match this filter in the last 24 hours.</p>
          )}
          <p className="text-[10px] text-muted-foreground">
            Finnhub headlines → validated → de-duplicated → classified → scored.
            {r && ` ${r.received} received · ${r.duplicates} duplicates · ${r.missingSource + r.invalidTimestamp} invalid · ${r.irrelevant} off-topic · ${r.tooOld} older than 24 h.`}
            {retrievedAt && ` Retrieved ${formatIST(retrievedAt, { hour: "2-digit", minute: "2-digit", hour12: false })} IST.`}
            {error && ` ${error}`} Sentiment is an analytical reading of the text, not a forecast.
          </p>
        </div>
      )}
    </Panel>
  );
}
