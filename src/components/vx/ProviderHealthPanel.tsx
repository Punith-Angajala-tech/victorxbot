import { Activity } from "lucide-react";
import { FreshnessBadge } from "./Badges";
import { Panel } from "./Panel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import type { EconomicIntel } from "@/hooks/use-economic-intel";
import { assessProvider, type ProviderHealth, type ProviderStatus } from "@/lib/intel/ProviderHealthMonitor";
import { FRESHNESS_RULES } from "@/lib/intel/types";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const DOT: Record<ProviderStatus, string> = {
  operational: "bg-bull",
  degraded: "bg-warning",
  down: "bg-bear",
  unconfigured: "bg-muted-foreground/40",
  checking: "bg-info animate-pulse-dot",
};

const STATUS_TEXT: Record<ProviderStatus, string> = {
  operational: "Operational",
  degraded: "Degraded",
  down: "Down",
  unconfigured: "Not configured",
  checking: "Checking",
};

export function ProviderHealthPanel({ intel, feed, now }: { intel: EconomicIntel; feed: MarketFeedState | null; now: number | null }) {
  if (now === null) return <Panel title="Data provider health" icon={Activity}>{null}</Panel>;
  const m = intel.macroMarkets.data;
  const rows: ProviderHealth[] = [];
  const q = feed?.quality;
  if (q?.providerId === "binance") {
    rows.push(
      assessProvider(
        {
          id: "binance",
          name: "Binance PAXG/USDT",
          role: "Live gold-proxy prices",
          configured: true,
          pending: q.status === "CONNECTING",
          dataAt: q.lastReceivedAt,
          error: q.status === "ERROR" || q.status === "DISCONNECTED" ? `Stream ${q.status.toLowerCase()}` : null,
          latencyMs: null,
          fromCache: false,
          stale: q.status === "STALE",
          rule: { freshMs: 15_000, staleMs: 60_000 },
        },
        now,
      ),
    );
  }
  rows.push(
    assessProvider(
      {
        id: "finnhub",
        name: "Finnhub",
        role: "Financial news",
        configured: intel.news.data?.configured ?? true,
        pending: intel.news.pending,
        dataAt: intel.news.data?.dataAt ?? null,
        error: intel.news.error,
        latencyMs: intel.news.data?.latencyMs ?? null,
        fromCache: intel.news.data?.fromCache ?? false,
        stale: intel.news.data?.stale ?? false,
        rule: FRESHNESS_RULES.news,
      },
      now,
    ),
    assessProvider(
      {
        id: "forexfactory",
        name: "Forex Factory",
        role: "Economic calendar",
        configured: true,
        pending: intel.calendar.pending,
        dataAt: intel.calendar.data?.dataAt ?? null,
        error: intel.calendar.error,
        latencyMs: intel.calendar.data?.latencyMs ?? null,
        fromCache: intel.calendar.data?.fromCache ?? false,
        stale: intel.calendar.data?.stale ?? false,
        rule: FRESHNESS_RULES.calendar,
      },
      now,
    ),
    assessProvider(
      {
        id: "treasury",
        name: "US Treasury",
        role: "Daily yield curves",
        configured: true,
        pending: intel.macroMarkets.pending,
        dataAt: m?.yields.meta.dataAt ?? null,
        error: intel.macroMarkets.error ?? m?.yields.meta.error ?? null,
        latencyMs: m?.yields.meta.latencyMs ?? null,
        fromCache: m?.yields.meta.fromCache ?? false,
        stale: m?.yields.meta.stale ?? false,
        rule: FRESHNESS_RULES.macroDaily,
      },
      now,
    ),
    assessProvider(
      {
        id: "ecb",
        name: "ECB reference rates",
        role: "Dollar index (via Frankfurter)",
        configured: true,
        pending: intel.macroMarkets.pending,
        dataAt: m?.usd.meta.dataAt ?? null,
        error: intel.macroMarkets.error ?? m?.usd.meta.error ?? null,
        latencyMs: m?.usd.meta.latencyMs ?? null,
        fromCache: m?.usd.meta.fromCache ?? false,
        stale: m?.usd.meta.stale ?? false,
        rule: FRESHNESS_RULES.macroDaily,
      },
      now,
    ),
  );

  return (
    <Panel title="Data provider health" icon={Activity}>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="flex items-start gap-2.5 text-xs">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[r.status])} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{r.name}</span>
                <span className="shrink-0 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">{STATUS_TEXT[r.status]}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span className="truncate">
                  {r.role} · {r.detail}
                </span>
                {r.status !== "unconfigured" && r.status !== "checking" && <FreshnessBadge freshness={r.freshness} className="shrink-0" />}
              </div>
              <div className="num mt-0.5 text-[10px] text-muted-foreground">
                {r.dataAt ? `Retrieved ${formatIST(r.dataAt, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST` : "No successful retrieval"}
                {r.latencyMs !== null && ` · ${r.latencyMs} ms`}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[10px] text-muted-foreground">cTrader live ticks: not connected (needs credentials and an always-on relay).</p>
    </Panel>
  );
}
