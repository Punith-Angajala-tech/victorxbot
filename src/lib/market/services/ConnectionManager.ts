export type FeedStatus = "CONNECTED" | "CONNECTING" | "DISCONNECTED" | "STALE" | "ERROR";
/** States the transport itself can be in; STALE is derived from data age by FeedHealthMonitor. */
export type ConnectionState = Exclude<FeedStatus, "STALE">;

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultScheduler: Scheduler = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface ConnectionOptions {
  /** Opens the transport. Resolve once connected; reject on failure. */
  connect: () => Promise<void>;
  /** Tears the transport down (called on stop and before each retry). */
  disconnect?: () => void;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  connectTimeoutMs?: number;
  scheduler?: Scheduler;
  onStateChange?: (state: ConnectionState, detail: string | null) => void;
}

/**
 * Owns connect / reconnect for one provider: connection timeout, exponential backoff,
 * and a hard reconnection limit after which it stops in ERROR.
 */
export class ConnectionManager {
  state: ConnectionState = "DISCONNECTED";
  detail: string | null = null;
  attempts = 0;
  private timer: unknown = null;
  private stopped = true;
  private readonly o: Required<Omit<ConnectionOptions, "disconnect" | "onStateChange">> & Pick<ConnectionOptions, "disconnect" | "onStateChange">;

  constructor(opts: ConnectionOptions) {
    this.o = {
      maxAttempts: 5,
      baseDelayMs: 1_000,
      maxDelayMs: 30_000,
      connectTimeoutMs: 10_000,
      scheduler: defaultScheduler,
      ...opts,
    };
  }

  start() {
    this.stopped = false;
    this.attempts = 0;
    void this.tryConnect();
  }

  stop() {
    this.stopped = true;
    if (this.timer !== null) this.o.scheduler.clearTimeout(this.timer);
    this.timer = null;
    this.o.disconnect?.();
    this.set("DISCONNECTED", "Stopped");
  }

  /** Provider calls this when an open connection drops. */
  handleDisconnect(reason: string) {
    if (this.stopped) return;
    this.o.disconnect?.();
    this.scheduleRetry(reason);
  }

  /** Backoff before retry `n` (1-based): base, 2×base, 4×base … capped. */
  delayFor(n: number): number {
    return Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** (n - 1));
  }

  private async tryConnect() {
    if (this.stopped) return;
    this.attempts++;
    this.set("CONNECTING", `Attempt ${this.attempts} of ${this.o.maxAttempts}`);
    let timeoutHandle: unknown = null;
    try {
      await Promise.race([
        this.o.connect(),
        new Promise<never>((_, reject) => {
          timeoutHandle = this.o.scheduler.setTimeout(() => reject(new Error("Connection timed out")), this.o.connectTimeoutMs);
        }),
      ]);
      if (this.stopped) return;
      this.attempts = 0;
      this.set("CONNECTED", null);
    } catch (e) {
      if (this.stopped) return;
      this.o.disconnect?.();
      this.scheduleRetry(e instanceof Error ? e.message : "Connection failed");
    } finally {
      if (timeoutHandle !== null) this.o.scheduler.clearTimeout(timeoutHandle);
    }
  }

  private scheduleRetry(reason: string) {
    if (this.attempts >= this.o.maxAttempts) {
      this.set("ERROR", `${reason} — reconnection limit (${this.o.maxAttempts}) reached`);
      return;
    }
    const delay = this.delayFor(Math.max(1, this.attempts));
    this.set("DISCONNECTED", `${reason} — retrying in ${Math.round(delay / 1000)}s`);
    this.timer = this.o.scheduler.setTimeout(() => {
      this.timer = null;
      void this.tryConnect();
    }, delay);
  }

  private set(state: ConnectionState, detail: string | null) {
    this.state = state;
    this.detail = detail;
    this.o.onStateChange?.(state, detail);
  }
}
