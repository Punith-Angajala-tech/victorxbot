import type { Candle, Provenance, Tick } from "../market/types";

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h";
export const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m", "1h", "4h"];
export const TF_SECONDS: Record<Timeframe, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400 };

/** Layer-level direction. UNAVAILABLE means the layer could not be evaluated and contributes nothing. */
export type Direction = "BULLISH" | "BEARISH" | "NEUTRAL" | "UNAVAILABLE";
export type Vote = "bullish" | "bearish" | "neutral";
export type Side = "bullish" | "bearish";

/** One piece of evidence. `weight` is a configured research weight, not a probability. */
export interface Observation {
  id: string;
  label: string;
  vote: Vote;
  weight: number;
  detail: string;
  timeframe?: Timeframe;
}

export type LayerStatus = "VALID" | "DEGRADED" | "UNAVAILABLE";
export type LayerId = 1 | 2 | 3 | 4;

export interface LayerOutput<TData = unknown> {
  id: LayerId;
  name: string;
  direction: Direction;
  /** |bull − bear| / total observation weight, 0–1. */
  strength: number;
  bullWeight: number;
  bearWeight: number;
  totalWeight: number;
  observations: Observation[];
  supporting: Observation[];
  conflicting: Observation[];
  /** Share of this layer's required inputs that were available, 0–1. */
  dataQuality: number;
  status: LayerStatus;
  statusReason: string | null;
  summary: string;
  method: string;
  computedAt: number;
  data: TData;
}

/** Raw candles for one timeframe as delivered by a provider (may include the forming bar). */
export interface TimeframeInput {
  timeframe: Timeframe;
  candles: Candle[];
  provenance: Provenance;
  source: string;
  fetchedAt: number | null;
  error: string | null;
  /** True when bars were built locally from 1m data rather than delivered by the provider. */
  aggregated?: boolean;
}

export interface EngineInput {
  /** Instrument under research. */
  instrument: "XAUUSD";
  /** Instrument whose prices were actually used (e.g. PAXG/USDT proxy). */
  dataInstrument: string;
  nowMs: number;
  timeframes: Record<Timeframe, TimeframeInput>;
  /** Validated ticks (UTC ms). */
  ticks: Tick[];
  lastTick: Tick | null;
  /** When the last tick was received locally (UTC ms). */
  lastTickAt: number | null;
  feedConnected: boolean;
  provenance: Provenance;
  source: string;
}
