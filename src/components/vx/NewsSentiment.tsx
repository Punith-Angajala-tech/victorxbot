import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ExternalLink, Newspaper } from "lucide-react";
import { useMemo } from "react";
import { ProvenanceBadge } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { fetchMacroNews } from "@/lib/market/providers/feeds.functions";
import { aggregateSentiment, buildNewsFeed } from "@/lib/news";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const ago = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ${m % 60}m ago`;
};

export function NewsSentiment({ now }: { now: number | null }) {
  const getNews = useServerFn(fetchMacroNews);
  const news = useQuery({ queryKey: ["finnhub-news"], queryFn: () => getNews(), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  // Re-filter once a minute, not on every clock tick.
  const minuteMs = now === null ? null : Math.floor(now / 60_000) * 60_000;
  const items = useMemo(() => (news.data && minuteMs !== null ? buildNewsFeed(news.data.items, minuteMs) : null), [news.data, minuteMs]);
  const score = items && minuteMs !== null ? aggregateSentiment(items, minuteMs) : null;
  const pct = score === null ? 50 : ((score + 1) / 2) * 100;
  const error = news.error?.message ?? news.data?.error ?? null;

  return (
    <Panel title="Macro news & sentiment" icon={Newspaper} action={items && items.length > 0 && <ProvenanceBadge provenance="live" />}>
      {news.isPending || now === null ? (
        <Skeleton className="h-56" />
      ) : error && !items?.length ? (
        <div className="flex items-start gap-2 rounded-xl bg-bear/10 px-3 py-2 text-[11px] text-bear">
          <AlertTriangle className="mt-px size-3.5 shrink-0" /> {error} — no headlines substituted.
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-muted-foreground">Gold headline tilt · last 24h</span>
              <span className={cn("num font-semibold", score === null ? "text-muted-foreground" : score > 0.1 ? "text-bull" : score < -0.1 ? "text-bear" : "text-muted-foreground")}>
                {score === null ? "—" : `${score >= 0 ? "+" : "−"}${Math.abs(score).toFixed(2)}`}
              </span>
            </div>
            <div className="relative mt-2 h-1.5 rounded-full bg-muted">
              <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground" style={{ left: `${pct}%` }} />
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
              <span>Bearish</span>
              <span>Bullish</span>
            </div>
          </div>
          {items && items.length > 0 ? (
            <ul className="max-h-[320px] space-y-2.5 overflow-y-auto pr-1">
              {items.map((n) => (
                <li key={n.id} className="border-t border-border pt-2.5 first:border-0 first:pt-0">
                  {n.url ? (
                    <a href={n.url} target="_blank" rel="noopener noreferrer" className="group inline text-xs leading-snug font-medium hover:underline">
                      {n.headline}
                      <ExternalLink className="ml-1 inline size-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </a>
                  ) : (
                    <p className="text-xs leading-snug font-medium">{n.headline}</p>
                  )}
                  <p className="num mt-1 text-[10px] text-muted-foreground">
                    {n.source} · {formatIST(n.publishedAt, { hour: "2-digit", minute: "2-digit", hour12: false })} IST · {ago(now - n.publishedAt)} ·{" "}
                    <span className={n.sentiment > 0 ? "text-bull" : n.sentiment < 0 ? "text-bear" : undefined}>
                      {n.sentiment === 0 ? "neutral" : `${n.sentiment > 0 ? "+" : "−"}${Math.abs(n.sentiment).toFixed(2)}`}
                    </span>
                    {n.drivers.length > 0 && ` (${n.drivers.join(", ")})`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No gold-relevant headlines in the last 24 hours.</p>
          )}
          <p className="text-[10px] text-muted-foreground">
            Finnhub headlines filtered for gold-moving topics. Tilt is a transparent keyword score, not a forecast.
            {error && ` Partial feed: ${error}`}
          </p>
        </div>
      )}
    </Panel>
  );
}
