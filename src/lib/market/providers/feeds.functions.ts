import { createServerFn } from "@tanstack/react-start";
import type { EconomicEvent } from "../../calendar";
import { cachedFetch, EconomicDataCache, fetchChecked, HttpError, type CachedResult } from "../../intel/EconomicDataCache";
import type { CalendarValidationReport } from "../../intel/EconomicDataValidator";
import type { FeedMeta } from "../../intel/types";
import { frankfurterUrl, parseFrankfurterSeries, type UsdIndexRow } from "./ecb";
import { FINNHUB_NEWS_CATEGORIES, mergeHeadlines, parseFinnhubNews, type RawHeadline } from "./finnhub";
import { FOREX_FACTORY_HAS_ACTUALS, FOREX_FACTORY_URL, forexFactoryCoverageEnd, parseForexFactoryDetailed } from "./forexfactory";
import { mergeYieldCurves, treasuryCsvUrl, type YieldRow } from "./treasury";

/** One cache per worker isolate; best-effort (isolates can be recycled at any time). */
const cache = new EconomicDataCache();
const UA = "Mozilla/5.0 (compatible; VICTOR-X research dashboard)";

function meta<T>(r: CachedResult<T>, extraError: string | null = null): FeedMeta {
  return { fetchedAt: Date.now(), dataAt: r.storedAt, latencyMs: r.latencyMs, fromCache: r.fromCache, stale: r.stale, error: r.error ?? extraError };
}

export interface NewsResult extends FeedMeta {
  items: RawHeadline[];
  configured: boolean;
}

/** Finnhub general + forex headlines. The key stays server-side and is sent as a header. */
export const fetchMacroNews = createServerFn({ method: "GET" }).handler(async (): Promise<NewsResult> => {
  const key = process.env["FINNHUB_API_KEY"];
  if (!key) {
    return { items: [], configured: false, fetchedAt: Date.now(), dataAt: null, latencyMs: null, fromCache: false, stale: false, error: "Finnhub API key is not configured." };
  }
  const r = await cachedFetch(cache, {
    key: "finnhub-news",
    ttlMs: 4 * 60_000,
    maxStaleMs: 60 * 60_000,
    load: async () => {
      const results = await Promise.allSettled(
        FINNHUB_NEWS_CATEGORIES.map(async (category) => {
          const res = await fetchChecked(`https://finnhub.io/api/v1/news?category=${category}`, { headers: { "X-Finnhub-Token": key } });
          return parseFinnhubNews(await res.json());
        }),
      );
      const lists = results.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
      const failures = results.flatMap((x, i) => (x.status === "rejected" ? [`${FINNHUB_NEWS_CATEGORIES[i]}: ${(x.reason as Error).message}`] : []));
      if (failures.length) console.error("Finnhub news failures", failures);
      if (lists.length === 0) {
        const first = results.find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
        throw first?.reason instanceof HttpError ? first.reason : new Error(failures.join("; "));
      }
      return { items: mergeHeadlines(lists), partial: failures.length ? `Partial feed (${failures.join("; ")})` : null };
    },
  });
  if (r.error) console.error("Finnhub news", r.error);
  return { items: r.value?.items ?? [], configured: true, ...meta(r, r.value?.partial ?? null), ...(r.error ? { error: `Finnhub news: ${r.error}` } : {}) };
});

export interface CalendarResult extends FeedMeta {
  events: EconomicEvent[];
  source: string;
  report: CalendarValidationReport | null;
  /** End of the published schedule (UTC ms); events beyond it are not yet available. */
  coverageEnd: number | null;
  hasActuals: boolean;
}

/** This week's USD/EUR schedule from Forex Factory (Finnhub's calendar needs a paid plan). */
export const fetchEconomicCalendar = createServerFn({ method: "GET" }).handler(async (): Promise<CalendarResult> => {
  const source = "Forex Factory weekly calendar";
  const r = await cachedFetch(cache, {
    key: "ff-calendar",
    ttlMs: 25 * 60_000,
    maxStaleMs: 6 * 3_600_000,
    rateLimitBackoffMs: 10 * 60_000,
    load: async () => {
      const res = await fetchChecked(FOREX_FACTORY_URL, { headers: { "User-Agent": UA, Accept: "application/json" } });
      return parseForexFactoryDetailed(await res.json(), { nowMs: Date.now() });
    },
  });
  if (r.error) console.error("Calendar fetch", r.error);
  const events = r.value?.events ?? [];
  return {
    events,
    source,
    report: r.value?.report ?? null,
    coverageEnd: forexFactoryCoverageEnd(events),
    hasActuals: FOREX_FACTORY_HAS_ACTUALS,
    ...meta(r),
    ...(r.error ? { error: `Calendar ${r.stale ? "refresh failed" : "unavailable"} (${r.error})` } : {}),
  };
});

export interface MacroMarketsResult {
  yields: { rows: YieldRow[]; meta: FeedMeta };
  usd: { rows: UsdIndexRow[]; meta: FeedMeta };
}

async function loadYields(): Promise<YieldRow[]> {
  const year = new Date().getUTCFullYear();
  const get = async (y: number, kind: "nominal" | "real") => (await fetchChecked(treasuryCsvUrl(y, kind), { headers: { "User-Agent": UA, Accept: "text/csv" } }, 15_000)).text();
  const [nominal, real] = await Promise.all([get(year, "nominal"), get(year, "real").catch(() => null)]);
  let rows = mergeYieldCurves(nominal, real);
  if (rows.length < 8) {
    const [pn, pr] = await Promise.all([get(year - 1, "nominal"), get(year - 1, "real").catch(() => null)]);
    rows = [...mergeYieldCurves(pn, pr), ...rows];
  }
  if (rows.length === 0) throw new Error("Treasury CSV contained no rows");
  return rows.slice(-30);
}

async function loadUsd(): Promise<UsdIndexRow[]> {
  const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const res = await fetchChecked(frankfurterUrl(from), { headers: { "User-Agent": UA, Accept: "application/json" } });
  const rows = parseFrankfurterSeries(await res.json());
  if (rows.length === 0) throw new Error("No ECB reference rates returned");
  return rows;
}

/** Official end-of-day macro series: US Treasury yields and an ECB-fix dollar index. Keyless. */
export const fetchMacroMarkets = createServerFn({ method: "GET" }).handler(async (): Promise<MacroMarketsResult> => {
  const [y, u] = await Promise.all([
    cachedFetch(cache, { key: "treasury-yields", ttlMs: 60 * 60_000, maxStaleMs: 36 * 3_600_000, load: loadYields }),
    cachedFetch(cache, { key: "ecb-usd", ttlMs: 60 * 60_000, maxStaleMs: 36 * 3_600_000, load: loadUsd }),
  ]);
  if (y.error) console.error("Treasury yields", y.error);
  if (u.error) console.error("ECB rates", u.error);
  return { yields: { rows: y.value ?? [], meta: meta(y) }, usd: { rows: u.value ?? [], meta: meta(u) } };
});
