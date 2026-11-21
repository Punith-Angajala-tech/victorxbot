import type { Provenance } from "../types";
import type { ConnectionState, FeedStatus } from "./ConnectionManager";
import type { TickRejection } from "./TickProcessor";

export interface DataQualityReport {
  providerId: string;
  providerName: string;
  provenance: Provenance;
  status: FeedStatus;
  detail: string | null;
  lastReceivedAt: number | null;
  lastProviderTime: number | null;
  ageMs: number | null;
  received: number;
  accepted: number;
  duplicates: number;
  invalid: number;
  outOfOrder: number;
  missingBars: number;
  /** Mean provider-timestamp → receive delay over recent ticks. */
  feedLatencyMs: number | null;
  /** Mean local processing time per batch. */
  processingMs: number | null;
}

const WINDOW = 50;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Collects feed statistics and derives the explicit feed status, including STALE. */
export class FeedHealthMonitor {
  private connection: ConnectionState = "DISCONNECTED";
  private detail: string | null = null;
  private lastReceivedAt: number | null = null;
  private lastProviderTime: number | null = null;
  private latencies: number[] = [];
  private processing: number[] = [];
  private counts = { received: 0, accepted: 0, duplicates: 0, invalid: 0, outOfOrder: 0 };
  missingBars = 0;

  constructor(
    private provider: { id: string; name: string; provenance: Provenance; timestamps?: "provider" | "receipt" },
    private staleAfterMs = 5_000,
  ) {}

  setConnection(state: ConnectionState, detail: string | null = null) {
    this.connection = state;
    this.detail = detail;
  }

  recordAccepted(providerTime: number, receivedAt: number) {
    this.counts.received++;
    this.counts.accepted++;
    this.lastReceivedAt = receivedAt;
    this.lastProviderTime = providerTime;
    // Receipt-stamped quotes have no provider clock, so latency would always read 0 — leave it unmeasured.
    if (this.provider.timestamps !== "receipt") this.push(this.latencies, Math.max(0, receivedAt - providerTime));
  }

  recordRejected(reason: TickRejection) {
    this.counts.received++;
    if (reason === "duplicate") this.counts.duplicates++;
    else if (reason === "invalid") this.counts.invalid++;
    else this.counts.outOfOrder++;
  }

  recordProcessing(ms: number) {
    this.push(this.processing, ms);
  }

  status(nowMs: number): FeedStatus {
    if (this.connection !== "CONNECTED") return this.connection;
    if (this.lastReceivedAt === null || nowMs - this.lastReceivedAt > this.staleAfterMs) return "STALE";
    return "CONNECTED";
  }

  report(nowMs: number): DataQualityReport {
    const status = this.status(nowMs);
    return {
      providerId: this.provider.id,
      providerName: this.provider.name,
      provenance: this.provider.provenance,
      status,
      detail: status === "STALE" ? `No data for over ${this.staleAfterMs / 1000}s` : this.detail,
      lastReceivedAt: this.lastReceivedAt,
      lastProviderTime: this.lastProviderTime,
      ageMs: this.lastReceivedAt === null ? null : Math.max(0, nowMs - this.lastReceivedAt),
      ...this.counts,
      missingBars: this.missingBars,
      feedLatencyMs: mean(this.latencies),
      processingMs: mean(this.processing),
    };
  }

  private push(arr: number[], v: number) {
    arr.push(v);
    if (arr.length > WINDOW) arr.shift();
  }
}
