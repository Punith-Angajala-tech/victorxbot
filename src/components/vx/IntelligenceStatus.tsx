import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Radar } from "lucide-react";
import { Tag } from "./Badges";
import { Panel } from "./Panel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import { fmtAge } from "@/lib/format";
import { DATA_ADAPTERS, type DataAdapterInfo } from "@/lib/market/adapters";
import { getProviderConfig, type ProviderConfig } from "@/lib/market/providers/config.functions";
import type { FeedStatus } from "@/lib/market/services/ConnectionManager";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<FeedStatus, "bull" | "info" | "muted" | "warn" | "bear"> = {
  CONNECTED: "bull",
  CONNECTING: "info",
  DISCONNECTED: "muted",
  STALE: "warn",
  ERROR: "bear",
};

function adapterState(a: DataAdapterInfo, cfg: ProviderConfig | undefined, feed: MarketFeedState | null): { label: string; dot: string } {
  if (a.id === "sim" || a.id === "binance") {
    const selected = feed?.quality.providerId === a.id;
    return selected ? { label: "In use", dot: a.id === "binance" ? "bg-bull" : "bg-warning" } : { label: "Standby", dot: "bg-muted-foreground/40" };
  }
  if (a.id === "finnhub") {
    if (!cfg) return { label: "Checking…", dot: "bg-muted-foreground/40" };
    return cfg.finnhub.configured ? { label: "Key set · news", dot: "bg-bull" } : { label: "Key missing", dot: "bg-muted-foreground/40" };
  }
  if (a.implementation === "active") return { label: a.role, dot: "bg-bull" };
  if (a.id === "ctrader") {
    if (!cfg) return { label: "Checking…", dot: "bg-muted-foreground/40" };
    return cfg.ctrader.configured
      ? { label: "Credentials set · relay required", dot: "bg-warning" }
      : { label: "Credentials missing", dot: "bg-muted-foreground/40" };
  }
  if (a.id === "dukascopy") return { label: "Public · load from chart", dot: "bg-info" };
  return { label: "Not connected", dot: "bg-muted-foreground/40" };
}

export function IntelligenceStatus({ feed, now }: { feed: MarketFeedState | null; now: number | null }) {
  const getConfig = useServerFn(getProviderConfig);
  const config = useQuery({ queryKey: ["provider-config"], queryFn: () => getConfig(), staleTime: 60_000, retry: 1 });
  const q = feed?.quality ?? null;
  const status: FeedStatus = q?.status ?? "CONNECTING";
  const age = q?.lastReceivedAt != null && now !== null ? Math.max(0, now - q.lastReceivedAt) : null;

  return (
    <Panel title="Market data status" icon={Radar} action={<Tag tone={STATUS_TONE[status]} dot={status === "CONNECTED"}>{status}</Tag>}>
      <div className="mb-3 flex items-baseline justify-between gap-2 text-[11px]">
        <span className="truncate font-medium">{q?.providerName ?? "Starting feed…"}</span>
        <span className="num shrink-0 text-muted-foreground">
          {q?.lastReceivedAt ? `${formatIST(q.lastReceivedAt, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST` : "—"}
        </span>
      </div>
      {q?.detail && <p className="-mt-2 mb-3 text-[11px] text-muted-foreground">{q.detail}</p>}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <Mini label="Age" value={fmtAge(age)} />
        <Mini label="Feed lag" value={q?.feedLatencyMs != null ? `${q.feedLatencyMs.toFixed(0)} ms` : q?.providerId === "binance" ? "n/a" : "—"} />
        <Mini label="Processing" value={q?.processingMs != null ? `${q.processingMs.toFixed(2)} ms` : "—"} />
        <Mini label="Missing" value={q ? String(q.missingBars) : "—"} tone={q?.missingBars ? "text-warning" : undefined} />
        <Mini label="Duplicates" value={q ? String(q.duplicates) : "—"} />
        <Mini label="Invalid / OOO" value={q ? `${q.invalid} / ${q.outOfOrder}` : "—"} tone={q && q.invalid + q.outOfOrder > 0 ? "text-bear" : undefined} />
      </div>
      <ul className="mt-4 space-y-1.5">
        {DATA_ADAPTERS.map((a) => {
          const s = adapterState(a, config.data, feed);
          return (
            <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn("size-1.5 shrink-0 rounded-full", s.dot)} />
                <span className="truncate font-medium">{a.name}</span>
              </span>
              <span className="shrink-0 text-right text-muted-foreground">{s.label}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: string | undefined }) {
  return (
    <div className="rounded-xl bg-muted/60 px-2.5 py-2">
      <div className="truncate text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className={cn("num mt-0.5 truncate text-sm font-semibold", tone)}>{value}</div>
    </div>
  );
}
