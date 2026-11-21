import { createServerFn } from "@tanstack/react-start";
import type { EconomicEvent } from "../../calendar";
import { FINNHUB_NEWS_CATEGORIES, mergeHeadlines, parseFinnhubNews, type RawHeadline } from "./finnhub";
import { FOREX_FACTORY_URL, parseForexFactory } from "./forexfactory";

export interface NewsResult {
  items: RawHeadline[];
  error: string | null;
  fetchedAt: number;
}

export interface CalendarResult {
  events: EconomicEvent[];
  source: string;
  error: string | null;
  fetchedAt: number;
}

/** Finnhub general + forex headlines. The key stays server-side and is sent as a header. */
export const fetchMacroNews = createServerFn({ method: "GET" }).handler(async (): Promise<NewsResult> => {
  const key = process.env["FINNHUB_API_KEY"];
  if (!key) return { items: [], error: "Finnhub API key is not configured.", fetchedAt: Date.now() };
  const results = await Promise.allSettled(
    FINNHUB_NEWS_CATEGORIES.map(async (category) => {
      const res = await fetch(`https://finnhub.io/api/v1/news?category=${category}`, { headers: { "X-Finnhub-Token": key } });
      if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "key rejected" : res.status === 429 ? "rate limited" : `HTTP ${res.status}`);
      return parseFinnhubNews(await res.json());
    }),
  );
  const lists = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failures = results.flatMap((r, i) => (r.status === "rejected" ? [`${FINNHUB_NEWS_CATEGORIES[i]}: ${(r.reason as Error).message}`] : []));
  if (failures.length) console.error("Finnhub news failures", failures);
  return {
    items: mergeHeadlines(lists),
    error: lists.length === 0 ? `Finnhub news unavailable (${failures.join("; ")})` : null,
    fetchedAt: Date.now(),
  };
});

/** This week's USD/EUR schedule from Forex Factory (Finnhub's calendar needs a paid plan). */
export const fetchEconomicCalendar = createServerFn({ method: "GET" }).handler(async (): Promise<CalendarResult> => {
  const source = "Forex Factory weekly calendar";
  try {
    const res = await fetch(FOREX_FACTORY_URL, { headers: { "User-Agent": "VICTOR-X research dashboard", Accept: "application/json" } });
    if (!res.ok) throw new Error(res.status === 429 ? "rate limited — try again in a few minutes" : `HTTP ${res.status}`);
    return { events: parseForexFactory(await res.json()), source, error: null, fetchedAt: Date.now() };
  } catch (e) {
    console.error("Calendar fetch failed", e);
    return { events: [], source, error: `Calendar unavailable (${e instanceof Error ? e.message : "request failed"})`, fetchedAt: Date.now() };
  }
});
