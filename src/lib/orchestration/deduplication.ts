import type { Timeframe } from "@/lib/engine/types";

export interface SignalDedupeInput {
  instrument: string;
  direction: "LONG" | "SHORT" | "NO TRADE";
  configHash: string;
  sessionKey: string;
  timeframes: Record<Timeframe, { last: number | null; lastClose: number | null }>;
}

export type MarketSnapshotIdentity = Omit<SignalDedupeInput, "direction">;

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").toUpperCase();
}

/** Keys only completed-bar identity and analysis configuration, never forming-bar ticks. */
export function buildSignalDedupeKey(input: SignalDedupeInput): string {
  return `VX-SIG-${stableHash(JSON.stringify({ ...marketIdentity(input), direction: input.direction }))}`;
}

function marketIdentity(input: MarketSnapshotIdentity): Omit<SignalDedupeInput, "direction"> {
  return {
    instrument: input.instrument,
    configHash: input.configHash,
    sessionKey: input.sessionKey,
    timeframes: Object.fromEntries(
      Object.entries(input.timeframes)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([timeframe, candle]) => [timeframe, { last: candle.last, lastClose: candle.lastClose }]),
    ) as Record<Timeframe, { last: number | null; lastClose: number | null }>,
  };
}

export function buildMarketSnapshotKey(input: MarketSnapshotIdentity): string {
  return `VX-MKT-${stableHash(JSON.stringify(marketIdentity(input)))}`;
}