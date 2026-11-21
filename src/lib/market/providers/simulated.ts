import { SIMULATED_SOURCE, SimulatedXauFeed } from "../simulator";
import type { Candle } from "../types";
import type { ProviderSink, TickProvider } from "./types";

/** Development provider: seeded synthetic quotes. Always labeled "simulated". */
export class SimulatedProvider implements TickProvider {
  readonly info = { id: "sim", name: SIMULATED_SOURCE, provenance: "simulated" as const, instrument: "XAUUSD" };
  private feed: SimulatedXauFeed;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private opts: { seed: number; nowMs: number; intervalMs?: number },
  ) {
    this.feed = new SimulatedXauFeed({ seed: opts.seed, nowMs: opts.nowMs });
  }

  history(): Candle[] {
    return this.feed.history;
  }

  async connect(sink: ProviderSink): Promise<void> {
    this.disconnect();
    const emit = () => {
      const now = Date.now();
      sink.onTicks(this.feed.nextTicks(now), now);
    };
    emit();
    this.timer = setInterval(emit, this.opts.intervalMs ?? 500);
  }

  disconnect() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
