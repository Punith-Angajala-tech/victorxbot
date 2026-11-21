/** Where a number came from. Shown next to every price so simulated data is never mistaken for live. */
export type Provenance = "simulated" | "sample" | "historical" | "live";

/** OHLCV bar. `time` is the bar open in UTC seconds. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Quote tick. `time` is UTC milliseconds. */
export interface Tick {
  time: number;
  bid: number;
  ask: number;
}

export const INSTRUMENT = "XAUUSD" as const;

export const PROVENANCE_LABEL: Record<Provenance, string> = {
  simulated: "Simulated",
  sample: "Sample",
  historical: "Historical",
  live: "Live",
};

export const mid = (t: Tick) => (t.bid + t.ask) / 2;
export const round2 = (n: number) => Math.round(n * 100) / 100;
