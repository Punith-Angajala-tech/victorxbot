import type { Candle, Provenance, Tick } from "../types";

export interface ProviderInfo {
  id: string;
  name: string;
  provenance: Provenance;
}

export interface ProviderSink {
  /** Raw ticks exactly as normalized from the provider (UTC ms), before validation. */
  onTicks(ticks: Tick[], receivedAt: number): void;
  /** An open connection dropped; the ConnectionManager decides whether to retry. */
  onDisconnect(reason: string): void;
}

/** A streaming quote source. Implementations must not execute orders. */
export interface TickProvider {
  info: ProviderInfo;
  /** Optional seed history (1m bars) delivered before streaming starts. */
  history?(): Candle[];
  connect(sink: ProviderSink): Promise<void>;
  disconnect(): void;
}
