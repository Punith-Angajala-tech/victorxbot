import type { Candle, Provenance, Tick } from "../types";

export interface ProviderInfo {
  id: string;
  name: string;
  provenance: Provenance;
  /** Instrument actually streamed, e.g. "XAUUSD" or the "PAXG/USDT" gold proxy. Defaults to XAUUSD. */
  instrument?: string;
  /** "receipt" when the source does not stamp quotes, so feed latency cannot be measured. */
  timestamps?: "provider" | "receipt";
}

export interface ProviderSink {
  /** Raw ticks exactly as normalized from the provider (UTC ms), before validation. */
  onTicks(ticks: Tick[], receivedAt: number): void;
  /** An open connection dropped; the ConnectionManager decides whether to retry. */
  onDisconnect(reason: string): void;
  /** Replace bar history with provider-supplied 1m candles (UTC s). `error` reports a failed history load. */
  onHistory?(candles: Candle[], error: string | null): void;
}

/** A streaming quote source. Implementations must not execute orders. */
export interface TickProvider {
  info: ProviderInfo;
  /** Optional seed history (1m bars) delivered before streaming starts. */
  history?(): Candle[];
  connect(sink: ProviderSink): Promise<void>;
  disconnect(): void;
}
