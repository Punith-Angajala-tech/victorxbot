import { useEffect, useState } from "react";
import { SimulatedProvider } from "@/lib/market/providers/simulated";
import type { DataQualityReport } from "@/lib/market/services/FeedHealthMonitor";
import { MarketDataService } from "@/lib/market/services/MarketDataService";
import type { Candle, Provenance, Tick } from "@/lib/market/types";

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
  connected: boolean;
  quality: DataQualityReport;
}

/**
 * Streaming XAUUSD feed through the MarketDataService. Uses the simulated provider
 * until a verified live provider is available; provenance travels with the data.
 */
export function useMarketFeed(): MarketFeedState | null {
  const [state, setState] = useState<MarketFeedState | null>(null);

  useEffect(() => {
    const start = Date.now();
    const service = new MarketDataService({
      provider: new SimulatedProvider({ seed: Math.floor(start / 86_400_000), nowMs: start }),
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
        connected: s.quality.status === "CONNECTED",
        quality: s.quality,
      });
    });
    service.start();
    return () => {
      unsubscribe();
      service.stop();
    };
  }, []);

  return state;
}
