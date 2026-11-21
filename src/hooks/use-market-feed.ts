import { useEffect, useState } from "react";
import { applyTickToCandles } from "@/lib/market/candles";
import { SIMULATED_SOURCE, SimulatedXauFeed } from "@/lib/market/simulator";
import type { Candle, Provenance, Tick } from "@/lib/market/types";
import { filterDuplicateTicks } from "@/lib/market/validation";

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
}

const TICK_INTERVAL_MS = 500;
const TICK_RETENTION_MS = 60_000;

/** Client-only simulated XAUUSD feed. Swap for a server-side adapter once a live source is verified. */
export function useMarketFeed(): MarketFeedState | null {
  const [state, setState] = useState<MarketFeedState | null>(null);

  useEffect(() => {
    const start = Date.now();
    const feed = new SimulatedXauFeed({ seed: Math.floor(start / 86_400_000), nowMs: start });
    let candles = feed.history;
    let ticks: Tick[] = [];
    let total = 0;
    let dup = 0;

    const step = () => {
      const t0 = performance.now();
      const now = Date.now();
      const batch = feed.nextTicks(now);
      total += batch.length;
      const { kept, removed } = filterDuplicateTicks(batch, ticks.at(-1) ?? null);
      dup += removed;
      for (const t of kept) candles = applyTickToCandles(candles, t, 60);
      ticks = [...ticks, ...kept].filter((t) => t.time > now - TICK_RETENTION_MS);
      const lastTick = ticks.at(-1) ?? null;
      setState({
        candles,
        ticks,
        lastTick,
        lastUpdateMs: lastTick?.time ?? null,
        latencyMs: performance.now() - t0,
        totalTicks: total,
        duplicatesFiltered: dup,
        provenance: "simulated",
        source: SIMULATED_SOURCE,
        connected: true,
      });
    };

    step();
    const id = setInterval(step, TICK_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  return state;
}
