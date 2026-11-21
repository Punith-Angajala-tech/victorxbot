import { Radar } from "lucide-react";
import { Tag } from "./Badges";
import { Panel } from "./Panel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import { fmtAge } from "@/lib/format";
import { DATA_ADAPTERS } from "@/lib/market/adapters";
import { dataFreshness, detectGaps, validateCandles } from "@/lib/market/validation";
import { MAX_DATA_AGE_MS } from "@/lib/analysis/pipeline";
import { cn } from "@/lib/utils";

export function IntelligenceStatus({ feed, now }: { feed: MarketFeedState | null; now: number | null }) {
  const issues = feed ? validateCandles(feed.candles).length : null;
  const gaps = feed ? detectGaps(feed.candles, 60).length : null;
  const age = feed?.lastUpdateMs != null && now !== null ? Math.max(0, now - feed.lastUpdateMs) : null;
  const fresh = feed && now !== null ? dataFreshness(feed.lastUpdateMs, now, MAX_DATA_AGE_MS) : "no-data";

  return (
    <Panel title="Market intelligence" icon={Radar} action={<Tag tone={fresh === "fresh" ? "bull" : "bear"} dot={fresh === "fresh"}>{fresh}</Tag>}>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Mini label="Feed age" value={fmtAge(age)} />
        <Mini label="Pipeline latency" value={feed?.latencyMs != null ? `${feed.latencyMs.toFixed(1)} ms` : "—"} />
        <Mini label="Candle issues" value={issues === null ? "—" : String(issues)} tone={issues ? "text-bear" : undefined} />
        <Mini label="Missing bars" value={gaps === null ? "—" : String(gaps)} />
        <Mini label="Ticks received" value={feed ? String(feed.totalTicks) : "—"} />
        <Mini label="Duplicates dropped" value={feed ? String(feed.duplicatesFiltered) : "—"} />
      </div>
      <ul className="mt-4 space-y-1.5">
        {DATA_ADAPTERS.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2">
              <span className={cn("size-1.5 shrink-0 rounded-full", a.status === "active" ? "bg-bull" : a.status === "degraded" ? "bg-warning" : "bg-muted-foreground/40")} />
              <span className="truncate font-medium">{a.name}</span>
            </span>
            <span className="shrink-0 text-muted-foreground">{a.status === "active" ? a.role : "Not connected"}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: string | undefined }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <div className="text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className={cn("num mt-0.5 text-sm font-semibold", tone)}>{value}</div>
    </div>
  );
}
