import { CircleDot } from "lucide-react";
import { ProvenanceBadge, Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import { fmtPct, fmtPrice, fmtSigned } from "@/lib/format";
import { mid } from "@/lib/market/types";
import { getMarketHours } from "@/lib/session";
import { cn } from "@/lib/utils";

const HOURS_LABEL = { open: "Market open", weekend: "Closed · weekend", "daily-break": "Daily break" } as const;

export function MarketStatusCard({ feed, now }: { feed: MarketFeedState | null; now: number | null }) {
  const tick = feed?.lastTick ?? null;
  const price = tick ? mid(tick) : null;
  const first = feed?.candles[0]?.open ?? null;
  const change = price !== null && first !== null ? price - first : null;
  const hours = now !== null ? getMarketHours(now) : null;
  const proxy = feed !== null && feed.instrument !== "XAUUSD";
  const note =
    feed?.provenance === "simulated"
      ? "Indicative hours · prices simulated"
      : proxy
        ? hours && !hours.open
          ? "PAXG trades 24/7 · spot gold is closed, prices may diverge"
          : "Gold-backed token · tracks XAUUSD, small premium possible"
        : "Indicative hours";

  return (
    <Panel title={proxy ? `${feed!.instrument} · Gold proxy` : "XAUUSD · Spot gold"} icon={CircleDot} action={feed && <ProvenanceBadge provenance={feed.provenance} />}>
      {price === null || change === null || first === null ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="num font-display text-[44px] leading-none font-semibold tracking-tight">{fmtPrice(price)}</div>
            <div className={cn("num mt-2 text-sm font-medium", change >= 0 ? "text-bull" : "text-bear")}>
              {fmtSigned(change)} <span className="opacity-70">({fmtPct(change / first)})</span>
              <span className="ml-2 text-xs text-muted-foreground">since data start</span>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <Stat label="Bid" value={fmtPrice(tick!.bid)} />
            <Stat label="Ask" value={fmtPrice(tick!.ask)} />
            <Stat label="Spread" value={(tick!.ask - tick!.bid).toFixed(2)} />
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            {hours && (
              <Tag tone={hours.open ? "bull" : "muted"} dot={hours.open}>
                {proxy ? "Gold · " : ""}
                {HOURS_LABEL[hours.reason]}
              </Tag>
            )}
            <span className="text-[11px] text-muted-foreground">{note}</span>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <dt className="text-[10px] tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="num mt-0.5 text-sm font-semibold">{value}</dd>
    </div>
  );
}
