import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import { aggregateCompleted } from "@/lib/engine/timeframes";
import { TIMEFRAMES, type Timeframe, type TimeframeInput } from "@/lib/engine/types";
import { fetchBinanceKlines } from "@/lib/market/providers/binance";
import type { FeedSource, MarketFeedState } from "./use-market-feed";

/** Refresh cadence per timeframe — roughly a fraction of the bar length. */
const REFRESH_MS: Record<Timeframe, number> = { "1m": 20_000, "5m": 60_000, "15m": 120_000, "1h": 300_000, "4h": 600_000 };
const SOURCE = "Binance PAXG/USDT klines";

/**
 * Multi-timeframe candles for the analysis engine. Live PAXG uses exchange-reported klines
 * per timeframe (real volume, consistent bars); the simulator aggregates its own 1m bars, so
 * long timeframes simply lack history and are reported as insufficient.
 */
export function useTimeframeData(source: FeedSource, feed: MarketFeedState | null): Record<Timeframe, TimeframeInput> | null {
  const live = source === "paxg";
  const queries = useQueries({
    queries: TIMEFRAMES.map((tf) => ({
      queryKey: ["binance-klines", tf],
      queryFn: async () => ({ candles: await fetchBinanceKlines(tf, 1000), fetchedAt: Date.now() }),
      enabled: live,
      staleTime: REFRESH_MS[tf] / 2,
      refetchInterval: REFRESH_MS[tf],
      retry: 2,
    })),
  });

  const liveKey = queries.map((q) => q.dataUpdatedAt + ":" + q.errorUpdatedAt).join("|");
  // Simulator bars only change shape when a 1m bar closes; key on that to avoid re-aggregating per tick.
  const simCandles = !live ? feed?.candles : undefined;
  const simKey = simCandles ? `${simCandles.length}:${simCandles.at(-2)?.time ?? 0}` : "";

  return useMemo(() => {
    if (live) {
      const out = {} as Record<Timeframe, TimeframeInput>;
      TIMEFRAMES.forEach((tf, i) => {
        const q = queries[i]!;
        out[tf] = { timeframe: tf, candles: q.data?.candles ?? [], provenance: "live", source: SOURCE, fetchedAt: q.data?.fetchedAt ?? null, error: q.error ? q.error.message : null };
      });
      return out;
    }
    if (!feed || !simCandles) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const out = {} as Record<Timeframe, TimeframeInput>;
    for (const tf of TIMEFRAMES) {
      const candles = tf === "1m" ? simCandles : aggregateCompleted(simCandles, tf, nowSec).candles;
      out[tf] = { timeframe: tf, candles, provenance: feed.provenance, source: feed.source, fetchedAt: Date.now(), error: null, aggregated: tf !== "1m" };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, liveKey, simKey]);
}
