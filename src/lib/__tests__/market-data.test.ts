import { describe, expect, it } from "vitest";
import { CTraderProvider, PAYLOAD, parseSpotEvent, type JsonSocket } from "../market/providers/ctrader";
import { decodeDayFile, dukascopyDayUrl, listDays } from "../market/providers/dukascopy";
import type { ProviderSink, TickProvider } from "../market/providers/types";
import { CandleAggregator } from "../market/services/CandleAggregator";
import { ConnectionManager, type Scheduler } from "../market/services/ConnectionManager";
import { FeedHealthMonitor } from "../market/services/FeedHealthMonitor";
import { MarketDataService } from "../market/services/MarketDataService";
import { TickProcessor } from "../market/services/TickProcessor";
import { TimestampNormalizer } from "../market/services/TimestampNormalizer";
import type { Candle } from "../market/types";
import { countMissingBars } from "../market/validation";

const NOW = Date.parse("2026-11-20T12:00:00Z"); // Friday, market open
const bar = (time: number, o = 100, h = 101, l = 99, c = 100.5): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 1 });
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Manual clock for timers. */
function fakeScheduler() {
  let t = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const s: Scheduler & { advance(ms: number): Promise<void> } = {
    setTimeout: (fn, ms) => {
      timers.set(++id, { at: t + ms, fn });
      return id;
    },
    clearTimeout: (h) => void timers.delete(h as number),
    async advance(ms) {
      t += ms;
      for (const [k, v] of [...timers]) if (v.at <= t) {
        timers.delete(k);
        v.fn();
      }
      await flush();
    },
  };
  return s;
}

describe("TimestampNormalizer", () => {
  it("treats small numbers as seconds and large as milliseconds", () => {
    expect(TimestampNormalizer.toUtcMs(1_763_640_000)).toBe(1_763_640_000_000);
    expect(TimestampNormalizer.toUtcMs(1_763_640_000_123)).toBe(1_763_640_000_123);
  });
  it("converts zoned ISO strings to UTC and rejects zoneless ones", () => {
    expect(TimestampNormalizer.toUtcMs("2026-11-21T19:00:00+05:30")).toBe(Date.parse("2026-11-21T13:30:00Z"));
    expect(TimestampNormalizer.toUtcMs("2026-11-21T19:00:00")).toBeNull();
  });
  it("displays UTC instants in IST", () => {
    expect(TimestampNormalizer.formatIst(Date.parse("2026-11-21T13:30:00Z"))).toContain("19:00:00");
  });
});

describe("TickProcessor", () => {
  it("rejects an exact duplicate tick", () => {
    const p = new TickProcessor();
    const t = { time: NOW, bid: 4000, ask: 4000.3 };
    expect(p.process(t, NOW).ok).toBe(true);
    expect(p.process({ ...t }, NOW)).toMatchObject({ ok: false, reason: "duplicate" });
  });
  it("rejects a tick older than the last accepted one, but accepts same-ms requotes", () => {
    const p = new TickProcessor();
    p.process({ time: NOW, bid: 4000, ask: 4000.3 }, NOW);
    expect(p.process({ time: NOW - 50, bid: 4001, ask: 4001.3 }, NOW)).toMatchObject({ ok: false, reason: "out-of-order" });
    expect(p.process({ time: NOW, bid: 4000.1, ask: 4000.4 }, NOW).ok).toBe(true);
    expect(p.stats.outOfOrder).toBe(1);
  });
  it("rejects invalid prices: ask below bid, non-finite, outside sanity band", () => {
    const p = new TickProcessor();
    expect(p.process({ time: NOW, bid: 4000, ask: 3999 }, NOW)).toMatchObject({ ok: false, reason: "invalid" });
    expect(p.process({ time: NOW, bid: Number.NaN, ask: 4000 }, NOW)).toMatchObject({ ok: false, reason: "invalid" });
    expect(p.process({ time: NOW, bid: 4, ask: 4.1 }, NOW)).toMatchObject({ ok: false, reason: "invalid" });
    expect(p.stats.invalid).toBe(3);
  });
});

describe("CandleAggregator", () => {
  it("builds a 15m OHLC bar from fifteen 1m bars", () => {
    const m1 = Array.from({ length: 15 }, (_, i) => bar(i * 60, 100 + i, 102 + i, 98 - i, 101 + i));
    const [b] = CandleAggregator.aggregate(m1, "15m");
    expect(b).toMatchObject({ time: 0, open: 100, high: 116, low: 84, close: 115, volume: 15, complete: true });
  });
  it("marks a 1h bar with a missing minute as incomplete instead of filling it", () => {
    const m1 = Array.from({ length: 60 }, (_, i) => bar(i * 60)).filter((_, i) => i !== 30);
    const [b] = CandleAggregator.aggregate(m1, "1h");
    expect(b?.sourceBars).toBe(59);
    expect(b?.complete).toBe(false);
  });
  it("aligns 4h buckets to 00/04/08 UTC", () => {
    const out = CandleAggregator.aggregate([bar(3 * 3600), bar(5 * 3600)], "4h");
    expect(out.map((b) => b.time)).toEqual([0, 4 * 3600]);
  });
  it("refuses out-of-order source bars and dedupes on normalize", () => {
    expect(() => CandleAggregator.aggregate([bar(120), bar(60)], "5m")).toThrow();
    const n = CandleAggregator.normalizeSequence([bar(120), bar(60), bar(60, 1, 2, 0.5, 1)]);
    expect(n.candles.map((c) => c.time)).toEqual([60, 120]);
    expect(n.duplicates).toBe(1);
  });
});

describe("missing candle detection", () => {
  it("counts gaps during open hours but not over the weekend", () => {
    const fri = Date.parse("2026-11-20T21:58:00Z") / 1000;
    const sun = Date.parse("2026-11-22T23:00:00Z") / 1000;
    const open = (ms: number) => !(ms >= Date.parse("2026-11-20T22:00:00Z") && ms < Date.parse("2026-11-22T23:00:00Z"));
    const candles = [bar(fri), bar(fri + 60), bar(sun), bar(sun + 180)];
    expect(countMissingBars(candles, 60, open)).toBe(2);
  });
});

describe("ConnectionManager", () => {
  it("retries with exponential backoff and stops in ERROR at the reconnection limit", async () => {
    const sched = fakeScheduler();
    const states: string[] = [];
    let calls = 0;
    const cm = new ConnectionManager({
      connect: async () => {
        calls++;
        throw new Error("refused");
      },
      maxAttempts: 3,
      baseDelayMs: 1000,
      scheduler: sched,
      onStateChange: (s) => states.push(s),
    });
    expect(cm.delayFor(1)).toBe(1000);
    expect(cm.delayFor(3)).toBe(4000);
    cm.start();
    await flush();
    await sched.advance(1000);
    await sched.advance(2000);
    expect(calls).toBe(3);
    expect(cm.state).toBe("ERROR");
    expect(cm.detail).toContain("reconnection limit");
    expect(states).toEqual(["CONNECTING", "DISCONNECTED", "CONNECTING", "DISCONNECTED", "CONNECTING", "ERROR"]);
  });

  it("times out a hanging connect", async () => {
    const sched = fakeScheduler();
    const cm = new ConnectionManager({ connect: () => new Promise(() => {}), maxAttempts: 1, connectTimeoutMs: 500, scheduler: sched });
    cm.start();
    await sched.advance(500);
    expect(cm.state).toBe("ERROR");
    expect(cm.detail).toContain("timed out");
  });
});

describe("MarketDataService disconnection and reconnection", () => {
  class FakeProvider implements TickProvider {
    info = { id: "fake", name: "Fake", provenance: "live" as const };
    sink: ProviderSink | null = null;
    connects = 0;
    async connect(sink: ProviderSink) {
      this.connects++;
      this.sink = sink;
    }
    disconnect() {}
  }

  it("goes CONNECTED → DISCONNECTED on drop, then reconnects, and reports STALE without data", async () => {
    const sched = fakeScheduler();
    let now = NOW;
    const provider = new FakeProvider();
    const svc = new MarketDataService({ provider, now: () => now, staleAfterMs: 5000, connection: { scheduler: sched, baseDelayMs: 1000 } });
    svc.start();
    await flush();
    provider.sink!.onTicks([{ time: now, bid: 4000, ask: 4000.3 }], now);
    expect(svc.getSnapshot().quality.status).toBe("CONNECTED");

    provider.sink!.onDisconnect("socket closed");
    expect(svc.getSnapshot().quality.status).toBe("DISCONNECTED");
    await sched.advance(1000);
    expect(provider.connects).toBe(2);
    expect(svc.connection.state).toBe("CONNECTED");

    now += 6000;
    expect(svc.getSnapshot().quality.status).toBe("STALE");
    svc.stop();
  });

  it("counts rejected ticks in the quality report", () => {
    const provider = new FakeProvider();
    const svc = new MarketDataService({ provider, now: () => NOW });
    const t = { time: NOW, bid: 4000, ask: 4000.3 };
    svc.ingest([t, { ...t }, { time: NOW - 1000, bid: 4000, ask: 4000.2 }, { time: NOW, bid: -1, ask: 1 }], NOW);
    const q = svc.getSnapshot().quality;
    expect(q).toMatchObject({ accepted: 1, duplicates: 1, outOfOrder: 1, invalid: 1 });
  });
});

describe("FeedHealthMonitor", () => {
  it("passes ERROR through regardless of data age", () => {
    const m = new FeedHealthMonitor({ id: "x", name: "x", provenance: "live" });
    m.setConnection("ERROR", "auth failed");
    expect(m.report(NOW).status).toBe("ERROR");
  });
});

describe("cTrader adapter", () => {
  it("parses spot events in 1/100000 units and carries forward an omitted side", () => {
    const msg = { payloadType: PAYLOAD.SPOT_EVENT, payload: { symbolId: 41, bid: 401234000, ask: 401256000, timestamp: NOW } };
    const t1 = parseSpotEvent(msg, 41, null, NOW + 5);
    expect(t1).toEqual({ time: NOW, bid: 4012.34, ask: 4012.56 });
    const t2 = parseSpotEvent({ payloadType: PAYLOAD.SPOT_EVENT, payload: { symbolId: 41, bid: 401240000 } }, 41, t1, NOW + 10);
    expect(t2).toEqual({ time: NOW + 10, bid: 4012.4, ask: 4012.56 });
    expect(parseSpotEvent({ ...msg, payload: { ...msg.payload, symbolId: 1 } }, 41, null, NOW)).toBeNull();
  });

  it("authenticates app → account → subscribes, then streams ticks and reports drops", async () => {
    const sent: { payloadType: number }[] = [];
    const sock: JsonSocket = { send: (s) => void sent.push(JSON.parse(s)), close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
    const reply = (payloadType: number, payload: Record<string, unknown> = {}) => sock.onmessage?.({ data: JSON.stringify({ payloadType, payload }) });
    const p = new CTraderProvider({ clientId: "id", clientSecret: "s", accessToken: "t", accountId: 7, symbolId: 41, environment: "demo" }, () => sock, () => NOW);
    const ticks: unknown[] = [];
    const drops: string[] = [];
    const ready = p.connect({ onTicks: (t) => void ticks.push(...t), onDisconnect: (r) => void drops.push(r) });
    sock.onopen?.();
    reply(PAYLOAD.APP_AUTH_RES);
    reply(PAYLOAD.ACCOUNT_AUTH_RES);
    reply(PAYLOAD.SUBSCRIBE_SPOTS_RES);
    await ready;
    expect(sent.map((m) => m.payloadType)).toEqual([PAYLOAD.APP_AUTH_REQ, PAYLOAD.ACCOUNT_AUTH_REQ, PAYLOAD.SUBSCRIBE_SPOTS_REQ]);
    reply(PAYLOAD.SPOT_EVENT, { symbolId: 41, bid: 400000000, ask: 400030000, timestamp: NOW });
    expect(ticks).toHaveLength(1);
    sock.onclose?.({ reason: "server restart" });
    expect(drops).toEqual(["server restart"]);
    p.disconnect();
  });

  it("rejects the handshake on an auth error without exposing credentials", async () => {
    const sock: JsonSocket = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
    const p = new CTraderProvider({ clientId: "id", clientSecret: "SECRET", accessToken: "TOKEN", accountId: 7, symbolId: 41, environment: "demo" }, () => sock);
    const ready = p.connect({ onTicks: () => {}, onDisconnect: () => {} });
    sock.onmessage?.({ data: JSON.stringify({ payloadType: PAYLOAD.OA_ERROR_RES, payload: { errorCode: "CH_CLIENT_AUTH_FAILURE" } }) });
    await expect(ready).rejects.toThrow("cTrader error CH_CLIENT_AUTH_FAILURE");
    await ready.catch((e: Error) => expect(e.message).not.toMatch(/SECRET|TOKEN/));
  });
});

describe("Dukascopy adapter", () => {
  // Three 1m records (00:00, 00:01, 00:03) compressed in LZMA-alone format, as Dukascopy serves them.
  const FIXTURE = "XQAAgAD//////////wAAaQ2i++N/tMVzPOa5JR2L03jx9b6MCSaN2hlDZBLNvHA8d5pHftAe9imNNLEpw/SfNP/yaOgA";
  const bytes = Uint8Array.from(atob(FIXTURE), (c) => c.charCodeAt(0));

  it("uses zero-based months in the day URL", () => {
    expect(dukascopyDayUrl("2026-11-20")).toBe("https://datafeed.dukascopy.com/datafeed/XAUUSD/2026/10/20/BID_candles_min_1.bi5");
  });
  it("decodes a .bi5 day file into UTC 1m OHLCV candles (O, C, L, H order, ÷1000)", () => {
    const day = Date.parse("2026-11-20T00:00:00Z");
    const c = decodeDayFile(bytes, day);
    expect(c).toHaveLength(3);
    expect(c[0]).toEqual({ time: day / 1000, open: 4012.345, close: 4013, low: 4011, high: 4014.5, volume: 1.25 });
    expect(c[2]?.time).toBe(day / 1000 + 180);
    expect(countMissingBars(c, 60)).toBe(1);
  });
  it("treats an empty file as no data and limits date ranges", () => {
    expect(decodeDayFile(new Uint8Array(), 0)).toEqual([]);
    expect(listDays("2026-11-16", "2026-11-20")).toHaveLength(5);
    expect(() => listDays("2026-11-01", "2026-11-20")).toThrow("limited");
    expect(() => listDays("2026-11-20", "2026-11-19")).toThrow();
  });
});
