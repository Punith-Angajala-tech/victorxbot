import type { Provenance, Tick } from "../market/types";
import type { EngineInput, Timeframe, TimeframeInput } from "./types";

export interface FeedLike {
  ticks: Tick[];
  lastTick: Tick | null;
  lastUpdateMs: number | null;
  connected: boolean;
  provenance: Provenance;
  source: string;
  instrument: string;
}

/** Assemble the engine's input from the live feed (ticks, quote) and the per-timeframe candles. */
export function buildEngineInput(feed: FeedLike, timeframes: Record<Timeframe, TimeframeInput>, nowMs: number): EngineInput {
  return {
    instrument: "XAUUSD",
    dataInstrument: feed.instrument,
    nowMs,
    timeframes,
    ticks: feed.ticks,
    lastTick: feed.lastTick,
    lastTickAt: feed.lastUpdateMs,
    feedConnected: feed.connected,
    provenance: feed.provenance,
    source: `${feed.source}${feed.instrument === "XAUUSD" ? "" : ` · bars: ${timeframes["5m"].source}`}`,
  };
}
