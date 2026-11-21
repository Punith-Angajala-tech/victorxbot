import { getMarketHours } from "../../session";
import type { ProviderSink, TickProvider } from "../providers/types";
import type { Candle, Provenance, Tick } from "../types";
import { countMissingBars } from "../validation";
import { CandleAggregator } from "./CandleAggregator";
import { ConnectionManager, type ConnectionOptions } from "./ConnectionManager";
import { DataValidator } from "./DataValidator";
import { FeedHealthMonitor, type DataQualityReport } from "./FeedHealthMonitor";
import { TickProcessor } from "./TickProcessor";

export interface MarketSnapshot {
  candles: Candle[];
  ticks: Tick[];
  lastTick: Tick | null;
  quality: DataQualityReport;
  provenance: Provenance;
  source: string;
  instrument: string;
  /** Set when the provider's history request failed; bars then come from streamed ticks only. */
  historyError: string | null;
}

export interface MarketDataServiceOptions {
  provider: TickProvider;
  staleAfterMs?: number;
  maxBars?: number;
  tickRetentionMs?: number;
  now?: () => number;
  connection?: Omit<ConnectionOptions, "connect" | "disconnect" | "onStateChange">;
}

const isExpectedOpen = (ms: number) => getMarketHours(ms).open;

/**
 * XAUUSD pipeline: provider → TickProcessor (validate, dedupe, ordering) →
 * CandleAggregator (1m bars) → FeedHealthMonitor. One instance per provider.
 */
export class MarketDataService {
  readonly monitor: FeedHealthMonitor;
  readonly processor = new TickProcessor();
  readonly connection: ConnectionManager;
  private candles: Candle[] = [];
  private ticks: Tick[] = [];
  private historyError: string | null = null;
  private listeners = new Set<(s: MarketSnapshot) => void>();
  private now: () => number;
  private maxBars: number;
  private retention: number;

  constructor(private o: MarketDataServiceOptions) {
    this.now = o.now ?? (() => Date.now());
    this.maxBars = o.maxBars ?? 900;
    this.retention = o.tickRetentionMs ?? 60_000;
    this.monitor = new FeedHealthMonitor(o.provider.info, o.staleAfterMs ?? 5_000);

    const sink: ProviderSink = {
      onTicks: (ticks, receivedAt) => this.ingest(ticks, receivedAt),
      onDisconnect: (reason) => this.connection.handleDisconnect(reason),
      onHistory: (candles, error) => {
        this.historyError = error;
        if (!error) this.loadHistory(candles);
        this.emit();
      },
    };
    this.connection = new ConnectionManager({
      ...o.connection,
      connect: () => o.provider.connect(sink),
      disconnect: () => o.provider.disconnect(),
      onStateChange: (state, detail) => {
        this.monitor.setConnection(state, detail);
        this.emit();
      },
    });

    this.loadHistory(o.provider.history?.() ?? []);
  }

  start() {
    this.connection.start();
  }

  stop() {
    this.connection.stop();
  }

  subscribe(fn: (s: MarketSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSnapshot(): MarketSnapshot {
    return {
      candles: this.candles,
      ticks: this.ticks,
      lastTick: this.processor.lastTick,
      quality: this.monitor.report(this.now()),
      provenance: this.o.provider.info.provenance,
      source: this.o.provider.info.name,
      instrument: this.o.provider.info.instrument ?? "XAUUSD",
      historyError: this.historyError,
    };
  }

  /** Exposed for tests and replay; providers normally call it through the sink. */
  ingest(ticks: Tick[], receivedAt: number) {
    const t0 = performance.now();
    const before = this.candles.length;
    const now = this.now();
    for (const raw of ticks) {
      const r = this.processor.process(raw, now);
      if (!r.ok) {
        this.monitor.recordRejected(r.reason);
        continue;
      }
      this.candles = CandleAggregator.fromTick(this.candles, r.tick, 60, this.maxBars);
      this.ticks.push(r.tick);
      this.monitor.recordAccepted(r.tick.time, receivedAt);
    }
    const cutoff = now - this.retention;
    if (this.ticks.length && this.ticks[0]!.time <= cutoff) this.ticks = this.ticks.filter((t) => t.time > cutoff);
    else this.ticks = [...this.ticks];
    if (this.candles.length !== before) this.monitor.missingBars = countMissingBars(this.candles, 60, isExpectedOpen);
    this.monitor.recordProcessing(performance.now() - t0);
    this.emit();
  }

  private loadHistory(raw: Candle[]) {
    const valid = raw.filter((c) => DataValidator.validateCandle(c).length === 0);
    const { candles } = CandleAggregator.normalizeSequence(valid);
    this.candles = candles.slice(-this.maxBars);
    this.monitor.missingBars = countMissingBars(this.candles, 60, isExpectedOpen);
  }

  private emit() {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const fn of this.listeners) fn(snap);
  }
}
