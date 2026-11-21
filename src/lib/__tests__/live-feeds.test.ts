import { describe, expect, it } from "vitest";
import { BINANCE_WS_URLS, BinancePaxgProvider, parseBookTicker, parseKlines } from "../market/providers/binance";
import type { JsonSocket } from "../market/providers/ctrader";
import { mergeHeadlines, parseFinnhubNews } from "../market/providers/finnhub";
import { parseForexFactory } from "../market/providers/forexfactory";
import type { ProviderSink } from "../market/providers/types";
import { FeedHealthMonitor } from "../market/services/FeedHealthMonitor";
import { MarketDataService } from "../market/services/MarketDataService";
import type { Candle, Tick } from "../market/types";
import { aggregateSentiment, buildNewsFeed, scoreGoldHeadline } from "../news";

const NOW = Date.parse("2026-11-20T12:00:00Z");
const kline = (openMs: number, c = "3536.40") => [openMs, "3536.00", "3537.00", "3535.50", c, "1.25", openMs + 59_999, "0", 3, "0", "0", "0"];

class FakeSocket implements JsonSocket {
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {}
  send(t: string) {
    this.sent.push(t);
  }
  close() {
    this.closed = true;
  }
  quote(b: string, a: string) {
    this.onmessage?.({ data: JSON.stringify({ u: 1, s: "PAXGUSDT", b, B: "1", a, A: "1" }) });
  }
}

function sinkSpy() {
  const ticks: Tick[] = [];
  const history: { candles: Candle[]; error: string | null }[] = [];
  const disconnects: string[] = [];
  const sink: ProviderSink = {
    onTicks: (t) => ticks.push(...t),
    onDisconnect: (r) => disconnects.push(r),
    onHistory: (candles, error) => history.push({ candles, error }),
  };
  return { sink, ticks, history, disconnects };
}

describe("Binance PAXG parsing", () => {
  it("reads best bid/ask from bookTicker and ignores other symbols", () => {
    expect(parseBookTicker({ s: "PAXGUSDT", b: "3536.37", a: "3536.38" })).toEqual({ bid: 3536.37, ask: 3536.38 });
    expect(parseBookTicker({ s: "BTCUSDT", b: "1", a: "2" })).toBeNull();
    expect(parseBookTicker({ s: "PAXGUSDT", b: "x", a: "2" })).toBeNull();
  });

  it("converts kline open time to UTC seconds and drops malformed rows", () => {
    const rows = [kline(1_795_266_180_000), ["bad"], [1_795_266_240_000, "nope", "1", "1", "1", "1"]];
    expect(parseKlines(rows)).toEqual([{ time: 1_795_266_180, open: 3536, high: 3537, low: 3535.5, close: 3536.4, volume: 1.25 }]);
  });
});

describe("BinancePaxgProvider", () => {
  it("delivers history before streaming, then emits only price changes or 1s keep-alives", async () => {
    let t = NOW;
    let socket: FakeSocket | null = null;
    const p = new BinancePaxgProvider({
      now: () => t,
      fetchJson: async () => [kline(NOW - 120_000), kline(NOW - 60_000)],
      socketFactory: (url) => (socket = new FakeSocket(url)),
    });
    const s = sinkSpy();
    const connecting = p.connect(s.sink);
    await new Promise((r) => setTimeout(r, 0));
    expect(s.history[0]?.candles).toHaveLength(2);
    socket!.onopen?.();
    await connecting;

    socket!.quote("3536.37", "3536.38");
    t += 200;
    socket!.quote("3536.37", "3536.38"); // size-only change: skipped
    t += 300;
    socket!.quote("3536.40", "3536.41"); // price change: emitted
    t += 1_000;
    socket!.quote("3536.40", "3536.41"); // unchanged but 1s later: keep-alive
    expect(s.ticks.map((x) => [x.time - NOW, x.bid])).toEqual([
      [0, 3536.37],
      [500, 3536.4],
      [1500, 3536.4],
    ]);
  });

  it("reports a failed history load instead of substituting bars", async () => {
    let socket: FakeSocket | null = null;
    const p = new BinancePaxgProvider({ fetchJson: async () => Promise.reject(new Error("HTTP 451")), socketFactory: (u) => (socket = new FakeSocket(u)) });
    const s = sinkSpy();
    const c = p.connect(s.sink);
    await new Promise((r) => setTimeout(r, 0));
    socket!.onopen?.();
    await c;
    expect(s.history[0]?.candles).toEqual([]);
    expect(s.history[0]?.error).toContain("HTTP 451");
  });

  it("rotates to the fallback host after a failed handshake and reports drops after open", async () => {
    const urls: string[] = [];
    let socket: FakeSocket | null = null;
    const p = new BinancePaxgProvider({ fetchJson: async () => [kline(NOW)], socketFactory: (u) => (urls.push(u), (socket = new FakeSocket(u))) });
    const s = sinkSpy();
    const first = p.connect(s.sink);
    await new Promise((r) => setTimeout(r, 0));
    socket!.onerror?.({});
    await expect(first).rejects.toThrow("Binance socket error");
    const second = p.connect(s.sink);
    await new Promise((r) => setTimeout(r, 0));
    socket!.onopen?.();
    await second;
    expect(urls).toEqual([BINANCE_WS_URLS[0], BINANCE_WS_URLS[1]]);
    socket!.onclose?.({ reason: "24h limit" });
    expect(s.disconnects).toEqual(["24h limit"]);
  });
});

describe("MarketDataService with provider history", () => {
  it("replaces bars from onHistory and exposes history errors and the instrument", () => {
    let sink: ProviderSink | null = null;
    const svc = new MarketDataService({
      now: () => NOW,
      provider: {
        info: { id: "binance", name: "Binance", provenance: "live", instrument: "PAXG/USDT", timestamps: "receipt" },
        connect: async (s) => void (sink = s),
        disconnect: () => {},
      },
    });
    svc.start();
    const t0 = Math.floor(NOW / 60_000) * 60 - 120;
    sink!.onHistory!([0, 60, 120].map((d) => ({ time: t0 + d, open: 3536, high: 3537, low: 3535, close: 3536.5, volume: 1 })), null);
    expect(svc.getSnapshot().candles).toHaveLength(3);
    expect(svc.getSnapshot().instrument).toBe("PAXG/USDT");
    sink!.onHistory!([], "Binance history unavailable");
    expect(svc.getSnapshot().historyError).toBe("Binance history unavailable");
    expect(svc.getSnapshot().candles).toHaveLength(3);
  });

  it("leaves feed latency unmeasured for receipt-stamped quotes", () => {
    const m = new FeedHealthMonitor({ id: "binance", name: "Binance", provenance: "live", timestamps: "receipt" });
    m.recordAccepted(NOW, NOW);
    expect(m.report(NOW).feedLatencyMs).toBeNull();
  });
});

describe("Finnhub news", () => {
  it("parses rows to UTC ms and drops rows without id, headline or datetime", () => {
    const rows = parseFinnhubNews([
      { id: 1, headline: " Fed signals rate cuts ", datetime: 1_795_213_307, source: "Reuters", url: "https://x.test/a", category: "general" },
      { id: 2, headline: "", datetime: 1_795_213_307 },
      { headline: "No id", datetime: 1_795_213_307 },
      { id: 3, headline: "No time" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "1", headline: "Fed signals rate cuts", publishedAt: 1_795_213_307_000, url: "https://x.test/a" });
  });

  it("merges categories without repeated ids or headlines, newest first", () => {
    const h = (id: string, headline: string, publishedAt: number) => ({ id, headline, summary: "", source: "s", url: null, category: "c", publishedAt });
    const merged = mergeHeadlines([[h("1", "Gold rises", 1), h("2", "Dollar falls", 3)], [h("1", "Gold rises", 1), h("9", "dollar falls", 2)]]);
    expect(merged.map((x) => x.id)).toEqual(["2", "1"]);
  });
});

describe("gold headline scoring", () => {
  it("scores conflict headlines as gold-supportive", () => {
    expect(scoreGoldHeadline("Iran says vessel hit mine east of Hormuz").score).toBeGreaterThan(0);
  });
  it("scores hawkish Fed and stronger dollar as gold-negative", () => {
    expect(scoreGoldHeadline("Fed signals another rate hike as dollar rises").score).toBeLessThan(0);
  });
  it("scores a falling gold price as negative even amid a sell-off word", () => {
    expect(scoreGoldHeadline("Gold falls 2% as traders book profits").score).toBeLessThan(0);
  });
  it("drops headlines with no gold-moving topic", () => {
    expect(scoreGoldHeadline("Home Depot vs. Lowe's: which stock has the edge?").relevant).toBe(false);
  });
  it("keeps the score within −1…+1", () => {
    const s = scoreGoldHeadline("War, missile attacks and sanctions spark safe-haven rush as dollar falls and yields drop on rate cut bets").score;
    expect(s).toBe(1);
  });

  it("builds a feed of relevant headlines from the last 24h only", () => {
    const h = (id: string, headline: string, hoursAgo: number) => ({ id, headline, summary: "", source: "s", url: null, category: "c", publishedAt: NOW - hoursAgo * 3_600_000 });
    const feed = buildNewsFeed([h("a", "Gold rises to record", 1), h("b", "Airline cabins get bigger", 1), h("c", "Gold rises again", 30)], NOW);
    expect(feed.map((x) => x.id)).toEqual(["a"]);
    expect(feed[0]?.provenance).toBe("live");
  });

  it("weights recent headlines more (one-hour half-life) and returns null when empty", () => {
    expect(aggregateSentiment([], NOW)).toBeNull();
    const s = aggregateSentiment([{ publishedAt: NOW, sentiment: 1 }, { publishedAt: NOW - 3_600_000, sentiment: -1 }], NOW)!;
    expect(s).toBeCloseTo(1 / 3, 6);
  });
});

describe("Forex Factory calendar", () => {
  it("keeps USD/EUR events, converts the ET offset to UTC and drops holidays", () => {
    const events = parseForexFactory([
      { title: "Core Retail Sales m/m", country: "USD", date: "2026-11-17T08:30:00-05:00", impact: "High", forecast: "0.4%", previous: "0.9%" },
      { title: "Bank Holiday", country: "USD", date: "2026-11-26T00:00:00-05:00", impact: "Holiday", forecast: "", previous: "" },
      { title: "GDP", country: "JPY", date: "2026-11-15T18:50:00-05:00", impact: "Low", forecast: "", previous: "" },
      { title: "ECB President Speaks", country: "EUR", date: "2026-11-16T09:00:00-05:00", impact: "Medium", forecast: "", previous: "" },
    ]);
    expect(events.map((e) => e.name)).toEqual(["ECB President Speaks", "Core Retail Sales m/m"]);
    expect(events[1]).toMatchObject({ time: Date.parse("2026-11-17T13:30:00Z"), impact: "high", forecast: "0.4%", previous: "0.9%", actual: null, provenance: "live" });
    expect(events[0]?.forecast).toBeNull();
  });
});
