import { useEffect, useState } from "react";
import { BinancePaxgProvider } from "@/lib/market/providers/binance";
import { SimulatedProvider } from "@/lib/market/providers/simulated";
import type { TickProvider } from "@/lib/market/providers/types";
import type { DataQualityReport } from "@/lib/market/services/FeedHealthMonitor";
import { MarketDataService } from "@/lib/market/services/MarketDataService";
import type { Candle, Provenance, Tick } from "@/lib/market/types";

export type FeedSource = "paxg" | "simulated";

export interface MarketFeedState {
  candles: Candle[];
  ticks: Tick[];
  lastTick: Tick | null;
  lastUpdateMs: number | null;
  latencyMs: number | null;
  totalTicks: number;
  duplicatesFiltered: number;
  provenance: Provenance;
  source: string;
  /** Instrument actually streamed — "PAXG/USDT" is a gold proxy, not spot XAUUSD. */
  instrument: string;
  historyError: string | null;
  connected: boolean;
  quality: DataQualityReport;
}

function createProvider(source: FeedSource, start: number): TickProvider {
  return source === "paxg"
    ? new BinancePaxgProvider()
    : new SimulatedProvider({ seed: Math.floor(start / 86_400_000), nowMs: start });
}

/**
 * Streaming gold feed through the MarketDataService. `paxg` streams Binance PAXG/USDT
 * (live, gold-backed token); `simulated` uses the seeded simulator. Provenance travels with the data.
 */
export function useMarketFeed(source: FeedSource): MarketFeedState | null {
  const [state, setState] = useState<MarketFeedState | null>(null);

  useEffect(() => {
    setState(null);
    const service = new MarketDataService({
      provider: createProvider(source, Date.now()),
      connection: { maxAttempts: 8, connectTimeoutMs: 15_000 },
    });
    const unsubscribe = service.subscribe((s) => {
      setState({
        candles: s.candles,
        ticks: s.ticks,
        lastTick: s.lastTick,
        lastUpdateMs: s.quality.lastReceivedAt,
        latencyMs: s.quality.processingMs,
        totalTicks: s.quality.received,
        duplicatesFiltered: s.quality.duplicates,
        provenance: s.provenance,
        source: s.source,
        instrument: s.instrument,
        historyError: s.historyError,
        connected: s.quality.status === "CONNECTED",
        quality: s.quality,
      });
    });
    service.start();
    return () => {
      unsubscribe();
      service.stop();
    };
  }, [source]);

  return state;
}
