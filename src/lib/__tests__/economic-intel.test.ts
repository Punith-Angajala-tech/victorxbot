/**
 * Stage 3 economic-intelligence tests. Every input below is a hand-written DEVELOPMENT FIXTURE
 * (mock provider responses), never shown in the app.
 */
import { describe, expect, it } from "vitest";
import type { EconomicEvent } from "../calendar";
import { parseFrankfurterSeries, usdIndexFromRates } from "../market/providers/ecb";
import type { RawHeadline } from "../market/providers/finnhub";
import { forexFactoryCoverageEnd, parseForexFactoryDetailed } from "../market/providers/forexfactory";
import { mergeYieldCurves, parseTreasuryCsv, type YieldRow } from "../market/providers/treasury";
import { cachedFetch, EconomicDataCache, HttpError, withRetry } from "../intel/EconomicDataCache";
import { actualVsForecast, buildEventViews, eventStatus, filterEvents, goldPriorityOf, parseEconomicValue } from "../intel/EconomicCalendarService";
import { countdownParts, formatCountdown } from "../intel/EventCountdownService";
import { assessEventRisk } from "../intel/EventRiskService";
import { processNews } from "../intel/FinancialNewsService";
import { classifyEvidence, readSentiment, sentimentOverview } from "../intel/GoldSentimentService";
import { buildMacroIntelligence } from "../intel/MacroIntelligenceService";
import { dedupeHeadlines, validateHeadlines } from "../intel/NewsDeduplicationService";
import { classifyTopics } from "../intel/NewsClassificationService";
import { assessProvider } from "../intel/ProviderHealthMonitor";
import { freshnessOf, FRESHNESS_RULES } from "../intel/types";
import { formatIST } from "../session";

const NOW = Date.parse("2026-11-20T12:00:00Z");
const MIN = 60_000;
const HOUR = 3_600_000;

const ev = (over: Partial<EconomicEvent> & { time: number }): EconomicEvent => ({
  id: `${over.time}|${over.name ?? "x"}`,
  name: "CPI m/m",
  currency: "USD",
  previous: null,
  forecast: null,
  actual: null,
  impact: "high",
  provenance: "live",
  ...over,
});

const head = (over: Partial<RawHeadline> & { headline: string }): RawHeadline => ({
  id: over.headline,
  summary: "",
  source: "Reuters",
  url: `https://example.com/${encodeURIComponent(over.headline)}`,
  category: "general",
  publishedAt: NOW - 30 * MIN,
  ...over,
});

describe("economic calendar validation", () => {
  it("rejects bad rows by reason and keeps valid USD/EUR events", () => {
    const { events, report } = parseForexFactoryDetailed(
      [
        { title: "CPI m/m", country: "USD", date: "2026-11-20T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%" },
        { title: "CPI m/m", country: "USD", date: "2026-11-20T08:30:00-05:00", impact: "High" },
        { title: "", country: "USD", date: "2026-11-20T10:00:00-05:00", impact: "Low" },
        { title: "Bad date", country: "USD", date: "not a date", impact: "Low" },
        { title: "Bank Holiday", country: "USD", date: "2026-11-26T00:00:00-05:00", impact: "Holiday" },
        { title: "Weird", country: "XYZ", date: "2026-11-20T10:00:00-05:00", impact: "Low" },
        { title: "GDP", country: "JPY", date: "2026-11-20T10:00:00-05:00", impact: "High" },
      ],
      { nowMs: NOW },
    );
    expect(events).toHaveLength(1);
    expect(events[0]!.time).toBe(Date.parse("2026-11-20T13:30:00Z"));
    expect(report).toMatchObject({ received: 7, accepted: 1, duplicates: 1, missingFields: 1, invalidTimestamps: 1, invalidCurrency: 1, outOfScope: 2 });
  });

  it("converts New York release times to IST across the US daylight-saving change", () => {
    // 08:30 New York is 18:00 IST under EDT (UTC−4) and 19:00 IST under EST (UTC−5).
    expect(formatIST(Date.parse("2026-03-06T08:30:00-05:00"), { hour: "2-digit", minute: "2-digit", hour12: false })).toBe("19:00");
    expect(formatIST(Date.parse("2026-03-13T08:30:00-04:00"), { hour: "2-digit", minute: "2-digit", hour12: false })).toBe("18:00");
  });

  it("marks gold-priority US releases only", () => {
    expect(goldPriorityOf({ name: "Non-Farm Employment Change", currency: "USD" })?.id).toBe("nfp");
    expect(goldPriorityOf({ name: "FOMC Meeting Minutes", currency: "USD" })?.id).toBe("fomc");
    expect(goldPriorityOf({ name: "FOMC Member Waller Speaks", currency: "USD" })?.id).toBe("fed-speech");
    expect(goldPriorityOf({ name: "Unemployment Claims", currency: "USD" })?.id).toBe("claims");
    expect(goldPriorityOf({ name: "ISM Services PMI", currency: "USD" })?.id).toBe("ism-svc");
    expect(goldPriorityOf({ name: "CPI Flash Estimate y/y", currency: "EUR" })).toBeNull();
  });

  it("reports release status honestly when the feed has no actual figures", () => {
    expect(eventStatus({ time: NOW + MIN, actual: null }, NOW, { feedHasActuals: false })).toBe("upcoming");
    expect(eventStatus({ time: NOW - MIN, actual: null }, NOW, { feedHasActuals: false })).toBe("unavailable");
    expect(eventStatus({ time: NOW - MIN, actual: null }, NOW, { feedHasActuals: true })).toBe("delayed");
    expect(eventStatus({ time: NOW - 2 * HOUR, actual: null }, NOW, { feedHasActuals: true })).toBe("unavailable");
    expect(eventStatus({ time: NOW - MIN, actual: "0.4%" }, NOW, { feedHasActuals: true })).toBe("released");
  });

  it("filters by impact, currency, IST day and upcoming", () => {
    const events = [
      ev({ time: NOW - HOUR, impact: "low" }),
      ev({ time: NOW + HOUR, impact: "high" }),
      ev({ time: NOW + 2 * HOUR, impact: "medium", currency: "EUR" }),
      // 2026-11-21 19:00 UTC is 00:30 on 22 Nov in IST — not "today" in IST.
      ev({ time: Date.parse("2026-11-21T19:00:00Z"), impact: "high" }),
    ];
    expect(filterEvents(events, "high", NOW)).toHaveLength(2);
    expect(filterEvents(events, "medium", NOW)).toHaveLength(1);
    expect(filterEvents(events, "usd", NOW)).toHaveLength(3);
    expect(filterEvents(events, "upcoming", NOW)).toHaveLength(3);
    expect(filterEvents(events, "today", NOW)).toHaveLength(3);
  });

  it("compares actual with forecast using configurable thresholds", () => {
    expect(parseEconomicValue("221K")).toEqual({ value: 221_000, unit: "" });
    expect(parseEconomicValue("-0.2%")).toEqual({ value: -0.2, unit: "%" });
    expect(actualVsForecast("0.6%", "0.3%")?.magnitude).toBe("large");
    expect(actualVsForecast("0.4%", "0.3%")?.magnitude).toBe("notable");
    expect(actualVsForecast("0.3%", "0.3%")?.magnitude).toBe("in-line");
    expect(actualVsForecast("260K", "220K")?.magnitude).toBe("large");
    expect(actualVsForecast("0.3%", "220K")).toBeNull();
    expect(actualVsForecast(null, "0.3%")).toBeNull();
  });

  it("puts the coverage end at the Sunday after the published week", () => {
    const events = [ev({ time: Date.parse("2026-11-15T21:30:00Z") }), ev({ time: Date.parse("2026-11-20T15:00:00Z") })];
    expect(forexFactoryCoverageEnd(events)).toBe(Date.parse("2026-11-22T04:00:00Z"));
    expect(forexFactoryCoverageEnd([])).toBeNull();
  });
});

describe("event countdown", () => {
  it("splits into days, hours, minutes and seconds", () => {
    expect(countdownParts(2 * 86_400_000 + 3 * HOUR + 4 * MIN + 5_999)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5, elapsed: false });
    expect(countdownParts(-90_000)).toMatchObject({ minutes: 1, seconds: 30, elapsed: true });
  });
  it("drops seconds beyond a day", () => {
    expect(formatCountdown(26 * HOUR + 5 * MIN)).toBe("1d 02h 05m");
    expect(formatCountdown(HOUR + 2 * MIN + 3_000)).toBe("01h 02m 03s");
    expect(formatCountdown(65_000)).toBe("01m 05s");
  });
});

describe("news pipeline", () => {
  it("drops headlines without a source or with future timestamps", () => {
    const { items, report } = validateHeadlines(
      [head({ headline: "Gold rises", source: "Unknown" }), head({ headline: "Gold falls", publishedAt: NOW + HOUR }), head({ headline: "Dollar slides", url: null })],
      NOW,
    );
    expect(items.map((i) => i.headline)).toEqual(["Dollar slides"]);
    expect(report).toMatchObject({ missingSource: 1, invalidTimestamp: 1, missingLink: 1 });
  });

  it("removes repeats by id, URL and near-identical headline, keeping the earliest", () => {
    const { items, removed } = dedupeHeadlines([
      head({ id: "1", headline: "Gold climbs to record as dollar weakens", publishedAt: NOW - 10 * MIN, source: "Later" }),
      head({ id: "2", headline: "Gold climbs to record as the dollar weakens", publishedAt: NOW - 50 * MIN, source: "First" }),
      head({ id: "3", headline: "Different story", url: "https://www.example.com/a?x=1" }),
      head({ id: "4", headline: "Another wording", url: "https://example.com/a" }),
      head({ id: "1", headline: "Same id" }),
    ]);
    expect(removed).toBe(2);
    expect(items).toHaveLength(3);
    expect(items.find((i) => i.headline.startsWith("Gold"))?.source).toBe("First");
  });

  it("classifies topics and drops off-topic headlines", () => {
    expect(classifyTopics("Fed's Waller says rate cuts possible as inflation cools")).toEqual(expect.arrayContaining(["fed", "rates"]));
    const r = processNews([head({ headline: "Apple unveils new iPhone" }), head({ headline: "Gold rallies as dollar slides" })], NOW);
    expect(r.items).toHaveLength(1);
    expect(r.report.irrelevant).toBe(1);
  });
});

describe("gold sentiment", () => {
  it("returns insufficient evidence when there is no directional cue", () => {
    const r = readSentiment("Traders await Fed decision");
    expect(r.sentiment).toBe("insufficient");
    expect(r.confidence).toBeNull();
  });
  it("classifies clear bullish and bearish text with explained factors", () => {
    const bull = readSentiment("Gold rallies as dollar slides and yields fall");
    expect(bull.sentiment).toBe("bullish");
    expect(bull.factors).toEqual(expect.arrayContaining(["gold", "usd", "yields"]));
    expect(bull.confidence).toBe(85);
    expect(readSentiment("Gold falls as dollar strengthens").sentiment).toBe("bearish");
  });
  it("flags conflicting cues as mixed", () => {
    expect(readSentiment("Dollar rises while traders bet on rate cuts").sentiment).toBe("mixed");
  });
  it("uses the documented thresholds", () => {
    expect(classifyEvidence(0, 0)).toEqual({ sentiment: "insufficient", confidence: null });
    expect(classifyEvidence(0.15, 0).sentiment).toBe("neutral");
    expect(classifyEvidence(0.4, 0)).toEqual({ sentiment: "bullish", confidence: 50 });
    expect(classifyEvidence(0.4, 0.35).sentiment).toBe("mixed");
    expect(classifyEvidence(2, 0).confidence).toBe(85);
  });
  it("needs three directional headlines for an overview", () => {
    const items = ["Gold rallies", "Dollar slides"].map((h) => ({ publishedAt: NOW, reading: readSentiment(h) }));
    expect(sentimentOverview(items, NOW).sentiment).toBe("insufficient");
    const more = [...items, { publishedAt: NOW, reading: readSentiment("Yields fall on growth fears") }];
    expect(sentimentOverview(more, NOW).sentiment).toBe("bullish");
  });
});

describe("macro sources", () => {
  it("parses Treasury CSVs and joins nominal with real yields", () => {
    const nominal = 'Date,"1 Mo","2 Yr","10 Yr"\n11/20/2026,4.19,4.63,4.92\n11/19/2026,4.20,4.76,5.04\n';
    const real = 'Date,"5 YR","10 YR"\n11/20/2026,2.53,2.77\n';
    expect(parseTreasuryCsv(nominal, ["2 Yr"])[0]).toEqual({ date: Date.UTC(2026, 10, 19), values: { "2 Yr": 4.76 } });
    expect(mergeYieldCurves(nominal, real)).toEqual([
      { date: Date.UTC(2026, 10, 19), y2: 4.76, y10: 5.04, real10: null },
      { date: Date.UTC(2026, 10, 20), y2: 4.63, y10: 4.92, real10: 2.77 },
    ]);
  });
  it("computes the DXY-weighted dollar index from ECB rates", () => {
    // ECB reference rates for 2026-11-20 rebased to USD (development fixture).
    const v = usdIndexFromRates({ EUR: 0.90481, JPY: 160.0, GBP: 0.75605, CAD: 1.4258, SEK: 10.0502, CHF: 0.8384 });
    expect(v).toBeCloseTo(103.24, 1);
    expect(usdIndexFromRates({ EUR: 0.9 })).toBeNull();
    expect(parseFrankfurterSeries({ base: "EUR", rates: {} })).toEqual([]);
  });
});

describe("macro intelligence", () => {
  const yields = (d10: number, d2: number, dReal: number): YieldRow[] =>
    [0, 1, 2, 3, 4, 5].map((i) => ({ date: NOW - (5 - i) * 86_400_000, y2: 4 + (d2 * i) / 5, y10: 4.5 + (d10 * i) / 5, real10: 2 + (dReal * i) / 5 }));
  const usd = (pct: number) => [0, 1, 2, 3, 4, 5].map((i) => ({ date: NOW - (5 - i) * 86_400_000, value: 100 * (1 + (pct * i) / 5) }));

  it("leans headwind when the dollar, real yields and 2Y yields all rise", () => {
    const m = buildMacroIntelligence({ nowMs: NOW, news: null, yields: yields(0.2, 0.2, 0.2), usd: usd(0.01), events: null, sources: [] });
    expect(m.lean).toBe("headwind");
    expect(m.factors.find((f) => f.id === "usd")?.tilt).toBe(-1);
    expect(m.factors.find((f) => f.id === "yields")?.tilt).toBe(-1);
    expect(m.supporting.map((f) => f.id)).toEqual(expect.arrayContaining(["usd", "yields", "rates"]));
  });
  it("does not treat rising inflation expectations as bullish when real yields rise too", () => {
    const m = buildMacroIntelligence({ nowMs: NOW, news: null, yields: yields(0.4, 0, 0.2), usd: usd(0), events: null, sources: [] });
    expect(m.factors.find((f) => f.id === "inflation")?.tilt).toBe(0);
  });
  it("reports insufficient evidence without data", () => {
    const m = buildMacroIntelligence({ nowMs: NOW, news: null, yields: null, usd: null, events: null, sources: [] });
    expect(m.lean).toBe("insufficient");
    expect(m.factors.every((f) => f.tilt === null)).toBe(true);
  });
});

describe("event risk", () => {
  const views = (events: EconomicEvent[]) => buildEventViews(events, NOW, { feedHasActuals: false });
  const risk = (events: EconomicEvent[] | null, extra: Partial<Parameters<typeof assessEventRisk>[0]> = {}) =>
    assessEventRisk({ nowMs: NOW, events: events && views(events), calendarError: null, coverageEnd: null, newsFreshness: "fresh", ...extra });

  it("is UNKNOWN without a calendar", () => {
    expect(risk(null, { calendarError: "HTTP 503" }).level).toBe("UNKNOWN");
  });
  it("is EXTREME within 15 minutes of a high-impact USD release", () => {
    expect(risk([ev({ time: NOW + 10 * MIN })]).level).toBe("EXTREME");
    expect(risk([ev({ time: NOW - 10 * MIN })]).level).toBe("EXTREME");
  });
  it("is HIGH within the hour and ELEVATED within four hours", () => {
    expect(risk([ev({ time: NOW + 45 * MIN })]).level).toBe("HIGH");
    expect(risk([ev({ time: NOW + 3 * HOUR })]).level).toBe("ELEVATED");
    expect(risk([ev({ time: NOW + 5 * HOUR })]).level).toBe("NORMAL");
  });
  it("caps EUR releases at ELEVATED and escalates clusters", () => {
    expect(risk([ev({ time: NOW + 10 * MIN, currency: "EUR" })]).level).toBe("ELEVATED");
    expect(risk([ev({ time: NOW + 2 * HOUR }), ev({ time: NOW + 2.5 * HOUR, name: "PPI m/m" })]).level).toBe("HIGH");
  });
  it("escalates on a large actual-vs-forecast surprise", () => {
    expect(risk([ev({ time: NOW - 90 * MIN, actual: "0.8%", forecast: "0.3%" })]).level).toBe("HIGH");
  });
  it("is UNKNOWN when the published schedule ends inside the next hour", () => {
    expect(risk([ev({ time: NOW + 10 * HOUR })], { coverageEnd: NOW + 30 * MIN }).level).toBe("UNKNOWN");
  });
  it("notes stale news without changing the level", () => {
    const r = risk([ev({ time: NOW + 10 * HOUR })], { newsFreshness: "stale" });
    expect(r.level).toBe("NORMAL");
    expect(r.notes).toHaveLength(1);
  });
});

describe("cache, retry and provider health", () => {
  it("serves fresh cache, then falls back to stale data on failure", async () => {
    const cache = new EconomicDataCache();
    let t = NOW;
    let calls = 0;
    const opts = { key: "k", ttlMs: MIN, maxStaleMs: HOUR, retry: { retries: 0, delayMs: 0 }, now: () => t };
    expect((await cachedFetch(cache, { ...opts, load: async () => ++calls })).value).toBe(1);
    expect((await cachedFetch(cache, { ...opts, load: async () => ++calls })).fromCache).toBe(true);
    t += 2 * MIN;
    const failed = await cachedFetch(cache, { ...opts, load: async () => Promise.reject(new HttpError(503, "x")) });
    expect(failed).toMatchObject({ value: 1, stale: true });
    t += 2 * HOUR;
    expect((await cachedFetch(cache, { ...opts, load: async () => Promise.reject(new HttpError(503, "x")) })).value).toBeNull();
  });
  it("backs off after a rate limit", async () => {
    const cache = new EconomicDataCache();
    let calls = 0;
    const load = async () => {
      calls++;
      throw new HttpError(429, "x");
    };
    const opts = { key: "r", ttlMs: MIN, maxStaleMs: HOUR, retry: { retries: 2, delayMs: 0 }, now: () => NOW, load };
    expect((await cachedFetch(cache, opts)).error).toBe("rate limited");
    await cachedFetch(cache, opts);
    expect(calls).toBe(1);
  });
  it("retries server errors but not client errors", async () => {
    let n = 0;
    await expect(withRetry(async () => (++n < 2 ? Promise.reject(new HttpError(500, "x")) : "ok"), { retries: 1, delayMs: 0 })).resolves.toBe("ok");
    n = 0;
    await expect(withRetry(async () => (++n, Promise.reject(new HttpError(401, "x"))), { retries: 3, delayMs: 0 })).rejects.toThrow();
    expect(n).toBe(1);
  });
  it("labels freshness and provider status", () => {
    expect(freshnessOf(NOW - 5 * MIN, NOW, FRESHNESS_RULES.news)).toBe("fresh");
    expect(freshnessOf(NOW - 20 * MIN, NOW, FRESHNESS_RULES.news)).toBe("delayed");
    expect(freshnessOf(NOW - 2 * HOUR, NOW, FRESHNESS_RULES.news)).toBe("stale");
    expect(freshnessOf(null, NOW, FRESHNESS_RULES.news)).toBe("unavailable");
    const probe = { id: "f", name: "F", role: "r", configured: true, pending: false, dataAt: NOW, error: null, latencyMs: 200, fromCache: false, stale: false, rule: FRESHNESS_RULES.news };
    expect(assessProvider(probe, NOW).status).toBe("operational");
    expect(assessProvider({ ...probe, configured: false }, NOW).status).toBe("unconfigured");
    expect(assessProvider({ ...probe, dataAt: null, error: "HTTP 503" }, NOW).status).toBe("down");
    expect(assessProvider({ ...probe, stale: true, error: "HTTP 503" }, NOW).status).toBe("degraded");
    expect(assessProvider({ ...probe, latencyMs: 8000 }, NOW).status).toBe("degraded");
  });
});
