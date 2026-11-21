import { Gauge } from "lucide-react";
import { FreshnessBadge, Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { SENTIMENT_LABEL, type GoldSentiment, type SentimentOverview } from "@/lib/intel/GoldSentimentService";
import type { Freshness } from "@/lib/intel/types";
import { cn } from "@/lib/utils";

export const SENTIMENT_TONE: Record<GoldSentiment, "bull" | "bear" | "warn" | "muted" | "info"> = {
  bullish: "bull",
  bearish: "bear",
  mixed: "warn",
  neutral: "info",
  insufficient: "muted",
};

const BAR: Record<GoldSentiment, string> = { bullish: "bg-bull", bearish: "bg-bear", mixed: "bg-warning", neutral: "bg-info", insufficient: "bg-muted-foreground/30" };

export function GoldSentimentOverview({ overview, freshness, error, pending }: { overview: SentimentOverview | null; freshness: Freshness; error: string | null; pending: boolean }) {
  return (
    <Panel title="Gold sentiment overview" icon={Gauge} action={overview ? <FreshnessBadge freshness={freshness} /> : null}>
      {pending ? (
        <Skeleton className="h-48" />
      ) : !overview ? (
        <p className="text-xs text-muted-foreground">{error ?? "News feed not configured"} — sentiment cannot be assessed.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <Tag tone={SENTIMENT_TONE[overview.sentiment]}>{SENTIMENT_LABEL[overview.sentiment]}</Tag>
              <p className="mt-2 text-[11px] text-muted-foreground">{overview.explanation}</p>
            </div>
            <div className="shrink-0 text-right">
              <div className="num font-display text-3xl font-semibold">{overview.confidence === null ? "—" : `${overview.confidence}%`}</div>
              <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Confidence</div>
            </div>
          </div>
          {overview.total > 0 && (
            <div>
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                {(Object.keys(BAR) as GoldSentiment[]).map((k) =>
                  overview.counts[k] ? <div key={k} className={BAR[k]} style={{ width: `${(overview.counts[k] / overview.total) * 100}%` }} title={`${SENTIMENT_LABEL[k]}: ${overview.counts[k]}`} /> : null,
                )}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                {(Object.keys(BAR) as GoldSentiment[]).map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", BAR[k])} />
                    {SENTIMENT_LABEL[k].replace(" for gold", "")} <span className="num ml-auto text-foreground">{overview.counts[k]}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <details className="text-[10px] text-muted-foreground">
            <summary className="cursor-pointer font-semibold text-foreground/80">How this is scored</summary>
            <p className="mt-1.5 leading-relaxed">
              Each headline is checked against documented cues (dollar, yields, Fed tone, conflict, safe-haven demand…). Cues add bullish or bearish weight; summary-only cues
              count half. Headlines with no cue are "insufficient evidence". The overview weights recent headlines more (6-hour half-life) and needs at least three
              directional headlines. The percentage shows how clearly the text points one way (capped at 85%) — it is not a probability that gold will move.
            </p>
          </details>
        </div>
      )}
    </Panel>
  );
}
