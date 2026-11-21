import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CandlestickChart, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { ProvenanceBadge } from "./Badges";
import { MarketChart, Segmented } from "./MarketChart";
import { Panel, Skeleton } from "./Panel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import { fetchDukascopyHistory, type HistoryResult } from "@/lib/market/providers/dukascopy.functions";
import { DUKASCOPY_MAX_DAYS } from "@/lib/market/providers/dukascopy";
import { CandleAggregator, TIMEFRAME_LIST, type Timeframe } from "@/lib/market/services/CandleAggregator";
import type { Provenance } from "@/lib/market/types";

type Source = "stream" | "historical";

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Most recent completed UTC weekday. */
function lastCompletedWeekday(nowMs: number): string {
  let t = Date.parse(`${isoDay(nowMs)}T00:00:00Z`) - 86_400_000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86_400_000;
  return isoDay(t);
}

export function ChartPanel({ feed, vwapAnchor }: { feed: MarketFeedState | null; vwapAnchor: number | null }) {
  const [source, setSource] = useState<Source>("stream");
  const [tf, setTf] = useState<Timeframe>("1m");
  const [range, setRange] = useState(() => {
    const d = lastCompletedWeekday(Date.now());
    return { from: d, to: d };
  });
  const [requested, setRequested] = useState<{ from: string; to: string } | null>(null);
  const fetchHistory = useServerFn(fetchDukascopyHistory);

  const history = useQuery({
    queryKey: ["dukascopy", requested?.from, requested?.to],
    queryFn: () => fetchHistory({ data: requested! }),
    enabled: source === "historical" && requested !== null,
    staleTime: Infinity,
    retry: false,
  });

  const base = source === "stream" ? (feed?.candles ?? null) : (history.data?.candles ?? null);
  const bars = useMemo(() => (base ? CandleAggregator.aggregate(base, tf) : null), [base, tf]);
  const partial = bars?.filter((b) => !b.complete).length ?? 0;
  const provenance: Provenance | null = source === "stream" ? (feed?.provenance ?? null) : history.data?.candles.length ? "historical" : null;

  return (
    <Panel
      title={`Market chart · ${source === "stream" ? (feed?.instrument ?? "XAUUSD") : "XAUUSD"}`}
      icon={CandlestickChart}
      action={provenance && <ProvenanceBadge provenance={provenance} />}
      className="h-full min-h-[440px]"
    >
      <div className="flex h-full flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Data source"
            value={source}
            onChange={setSource}
            options={[
              { value: "stream", label: feed?.provenance === "live" ? `Live ${feed.instrument}` : "Simulated feed" },
              { value: "historical", label: "Dukascopy history" },
            ]}
          />
          {source === "historical" && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setRequested({ ...range });
              }}
            >
              <DateField label="From" value={range.from} onChange={(from) => setRange((r) => ({ ...r, from }))} />
              <DateField label="To" value={range.to} onChange={(to) => setRange((r) => ({ ...r, to }))} />
              <button
                type="submit"
                className="rounded-full bg-primary/15 px-3 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/25"
              >
                Load
              </button>
            </form>
          )}
        </div>

        {source === "historical" && <HistoryStatus query={history} requested={requested} />}

        {bars && bars.length > 0 ? (
          <MarketChart
            candles={bars}
            vwapAnchor={source === "stream" ? vwapAnchor : null}
            seriesKey={`${source}:${feed?.source ?? ""}:${tf}:${requested?.from ?? ""}:${requested?.to ?? ""}`}
            toolbar={<Segmented label="Timeframe" value={tf} onChange={setTf} options={TIMEFRAME_LIST.map((t) => ({ value: t, label: t }))} />}
          />
        ) : source === "stream" ? (
          <Skeleton className="h-[360px]" />
        ) : (
          <div className="flex min-h-[320px] flex-1 items-center justify-center rounded-2xl border border-dashed border-hairline text-xs text-muted-foreground">
            {history.isFetching ? "Loading historical candles…" : history.data || history.error ? "No historical data to display." : "Pick a date range and load historical candles."}
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          {source === "stream"
            ? feed?.provenance === "live"
              ? `${feed.source} · live exchange quotes, a gold proxy rather than spot XAUUSD.${feed.historyError ? ` ${feed.historyError} — chart builds from streamed ticks only.` : ""}`
              : "Simulated prices — not market data."
            : history.data
              ? `${history.data.source} · historical, not live.`
              : `Up to ${DUKASCOPY_MAX_DAYS} completed UTC days per request.`}
          {partial > 0 && ` ${partial} partial bar${partial === 1 ? "" : "s"} built from incomplete source data — gaps are not filled.`}
        </p>
      </div>
    </Panel>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="num rounded-full border border-input bg-muted px-2.5 py-1 text-[11px] text-foreground [color-scheme:dark]"
      />
    </label>
  );
}

function HistoryStatus({
  query,
  requested,
}: {
  query: { isFetching: boolean; error: Error | null; data: HistoryResult | undefined };
  requested: { from: string; to: string } | null;
}) {
  if (!requested) return null;
  if (query.isFetching)
    return (
      <div className="flex items-center gap-2 text-[11px] text-info">
        <Loader2 className="size-3 animate-spin" /> CONNECTING · requesting Dukascopy {requested.from} → {requested.to}
      </div>
    );
  if (query.error)
    return (
      <div className="flex items-center gap-2 rounded-xl bg-bear/10 px-3 py-2 text-[11px] text-bear">
        <AlertTriangle className="size-3.5 shrink-0" /> ERROR · {query.error.message}
      </div>
    );
  const d = query.data;
  if (!d) return null;
  const failed = d.days.filter((x) => x.status === "error");
  return (
    <div className="space-y-1.5">
      <div className="num flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span>{d.candles.length} bars</span>
        <span>{d.missingBars} missing</span>
        <span>{d.duplicates} duplicates removed</span>
        <span>{d.invalid} invalid rejected</span>
      </div>
      {failed.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-[11px] text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            {failed.map((f) => `${f.date}: ${f.error}`).join(" · ")}
            {d.candles.length === 0 && " — nothing to display; no data was substituted."}
          </span>
        </div>
      )}
    </div>
  );
}
