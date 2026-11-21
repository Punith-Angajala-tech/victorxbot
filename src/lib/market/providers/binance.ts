import type { Candle, Tick } from "../types";
import type { JsonSocket } from "./ctrader";
import type { ProviderSink, TickProvider } from "./types";

/**
 * Binance PAXG/USDT adapter. PAXG is a token backed 1:1 by a troy ounce of gold, so it
 * tracks XAUUSD closely but is NOT spot gold: it trades 24/7, is quoted in USDT and can
 * carry a small premium/discount. Public market data only — no keys, no orders.
 */
export const BINANCE_SYMBOL = "PAXGUSDT";
/** Market-data-only hosts first, main exchange hosts as fallback. Rotated on failure. */
export const BINANCE_WS_URLS = [
  "wss://data-stream.binance.vision/ws/paxgusdt@bookTicker",
  "wss://stream.binance.com:9443/ws/paxgusdt@bookTicker",
] as const;
export const BINANCE_REST_URLS = ["https://data-api.binance.vision", "https://api.binance.com"] as const;

export type BinanceInterval = "1m" | "5m" | "15m" | "1h" | "4h";
export const klinesUrl = (base: string, limit: number, interval: BinanceInterval = "1m") => `${base}/api/v3/klines?symbol=${BINANCE_SYMBOL}&interval=${interval}&limit=${limit}`;

const num = (v: unknown) => (typeof v === "string" || typeof v === "number" ? Number(v) : NaN);

/** Best bid/ask from a `@bookTicker` message; null for anything else or malformed prices. */
export function parseBookTicker(raw: unknown): { bid: number; ask: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (m["s"] !== BINANCE_SYMBOL) return null;
  const bid = num(m["b"]);
  const ask = num(m["a"]);
  if (!Number.isFinite(bid) || !Number.isFinite(ask)) return null;
  return { bid, ask };
}

/** Binance kline rows → candles (open time in UTC seconds, base-asset volume). Malformed rows are dropped. */
export function parseKlines(raw: unknown): Candle[] {
  if (!Array.isArray(raw)) return [];
  const out: Candle[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const c: Candle = {
      time: Math.floor(num(row[0]) / 1000),
      open: num(row[1]),
      high: num(row[2]),
      low: num(row[3]),
      close: num(row[4]),
      volume: num(row[5]),
    };
    if (Object.values(c).every(Number.isFinite)) out.push(c);
  }
  return out;
}

export interface BinanceOptions {
  socketFactory?: (url: string) => JsonSocket;
  fetchJson?: (url: string) => Promise<unknown>;
  now?: () => number;
  /** Re-emit an unchanged quote at most this often so freshness reflects a live, quiet book. */
  keepAliveMs?: number;
  historyBars?: number;
}

const defaultFetch = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<unknown>;
};

export class BinancePaxgProvider implements TickProvider {
  readonly info = {
    id: "binance",
    name: "Binance PAXG/USDT (gold-backed token)",
    provenance: "live" as const,
    instrument: "PAXG/USDT",
    timestamps: "receipt" as const,
  };
  private socket: JsonSocket | null = null;
  private endpoint = 0;
  private last: { bid: number; ask: number; at: number } | null = null;
  private readonly socketFactory: (url: string) => JsonSocket;
  private readonly fetchJson: (url: string) => Promise<unknown>;
  private readonly now: () => number;
  private readonly keepAliveMs: number;
  private readonly historyBars: number;

  constructor(o: BinanceOptions = {}) {
    this.socketFactory = o.socketFactory ?? ((url) => new WebSocket(url) as unknown as JsonSocket);
    this.fetchJson = o.fetchJson ?? defaultFetch;
    this.now = o.now ?? (() => Date.now());
    this.keepAliveMs = o.keepAliveMs ?? 1_000;
    this.historyBars = o.historyBars ?? 900;
  }

  async connect(sink: ProviderSink): Promise<void> {
    this.disconnect();
    const history = await this.loadHistory();
    sink.onHistory?.(history.candles, history.error);
    await this.open(sink);
  }

  disconnect() {
    const ws = this.socket;
    this.socket = null;
    this.last = null;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }

  private async loadHistory(): Promise<{ candles: Candle[]; error: string | null }> {
    const errors: string[] = [];
    for (const base of BINANCE_REST_URLS) {
      try {
        const candles = parseKlines(await this.fetchJson(klinesUrl(base, this.historyBars)));
        if (candles.length) return { candles, error: null };
        errors.push(`${new URL(base).host}: empty response`);
      } catch (e) {
        errors.push(`${new URL(base).host}: ${e instanceof Error ? e.message : "request failed"}`);
      }
    }
    return { candles: [], error: `Binance history unavailable (${errors.join("; ")})` };
  }

  private open(sink: ProviderSink): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = BINANCE_WS_URLS[this.endpoint % BINANCE_WS_URLS.length]!;
      const ws = this.socketFactory(url);
      this.socket = ws;
      let open = false;
      const fail = (reason: string) => {
        if (this.socket !== ws) return;
        if (!open) {
          this.endpoint++; // try the next host on the next attempt
          reject(new Error(reason));
        } else sink.onDisconnect(reason);
        this.socket = null;
      };
      ws.onopen = () => {
        open = true;
        resolve();
      };
      ws.onerror = () => fail("Binance socket error");
      ws.onclose = (ev) => fail(ev.reason || "Binance connection closed");
      ws.onmessage = (ev) => {
        let msg: unknown;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const tick = this.toTick(parseBookTicker(msg));
        if (tick) sink.onTicks([tick], tick.time);
      };
    });
  }

  /**
   * bookTicker also fires on size-only changes; emit when a price changes, or re-confirm an
   * unchanged quote at most every `keepAliveMs`. Quotes carry no exchange timestamp, so
   * the receive time is used.
   */
  private toTick(q: { bid: number; ask: number } | null): Tick | null {
    if (!q) return null;
    const now = this.now();
    const changed = !this.last || q.bid !== this.last.bid || q.ask !== this.last.ask;
    if (!changed && now - this.last!.at < this.keepAliveMs) return null;
    this.last = { ...q, at: now };
    return { time: now, bid: q.bid, ask: q.ask };
  }
}

/**
 * Exchange-reported PAXG/USDT klines for one interval, rotating REST hosts on failure.
 * The newest row is the still-forming bar; callers must drop it before analysis.
 */
export async function fetchBinanceKlines(interval: BinanceInterval, limit = 1000, fetchJson: (url: string) => Promise<unknown> = defaultFetch): Promise<Candle[]> {
  const errors: string[] = [];
  for (const base of BINANCE_REST_URLS) {
    try {
      const candles = parseKlines(await fetchJson(klinesUrl(base, limit, interval)));
      if (candles.length) return candles;
      errors.push(`${new URL(base).host}: empty response`);
    } catch (e) {
      errors.push(`${new URL(base).host}: ${e instanceof Error ? e.message : "request failed"}`);
    }
  }
  throw new Error(`Binance ${interval} history unavailable (${errors.join("; ")})`);
}
