import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";
import { buildEventViews, type CalendarEventView } from "@/lib/intel/EconomicCalendarService";
import { assessEventRisk, type EventRisk } from "@/lib/intel/EventRiskService";
import { processNews, type NewsPipelineResult } from "@/lib/intel/FinancialNewsService";
import { sentimentOverview, type SentimentOverview } from "@/lib/intel/GoldSentimentService";
import { buildMacroIntelligence, type MacroIntelligence, type SourceReliability } from "@/lib/intel/MacroIntelligenceService";
import { FRESHNESS_RULES, freshnessOf, type FeedMeta, type Freshness } from "@/lib/intel/types";
import { fetchEconomicCalendar, fetchMacroMarkets, fetchMacroNews, type CalendarResult, type MacroMarketsResult, type NewsResult } from "@/lib/market/providers/feeds.functions";

export interface QueryState<T> {
  data: T | undefined;
  pending: boolean;
  /** Transport error (server function unreachable) or provider error reported by the server. */
  error: string | null;
}

export interface EconomicIntel {
  calendar: QueryState<CalendarResult> & { views: CalendarEventView[] | null; freshness: Freshness };
  news: QueryState<NewsResult> & { pipeline: NewsPipelineResult | null; freshness: Freshness };
  macroMarkets: QueryState<MacroMarketsResult>;
  sentiment: SentimentOverview | null;
  macro: MacroIntelligence | null;
  risk: EventRisk | null;
}

const errorOf = (q: { error: Error | null }, meta: Pick<FeedMeta, "error"> | undefined) => q.error?.message ?? meta?.error ?? null;

/**
 * Economic intelligence data for the dashboard: one query per provider, shared by every panel,
 * with the pure engines (calendar, news, sentiment, macro, risk) evaluated on top.
 * `now` is null until mount, so nothing time-dependent renders during SSR.
 */
export function useEconomicIntel(now: number | null): EconomicIntel {
  const getCalendar = useServerFn(fetchEconomicCalendar);
  const getNews = useServerFn(fetchMacroNews);
  const getMarkets = useServerFn(fetchMacroMarkets);
  const calendarQ = useQuery({ queryKey: ["economic-calendar"], queryFn: () => getCalendar(), staleTime: 20 * 60_000, refetchInterval: 20 * 60_000, retry: 1 });
  const newsQ = useQuery({ queryKey: ["finnhub-news"], queryFn: () => getNews(), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  const marketsQ = useQuery({ queryKey: ["macro-markets"], queryFn: () => getMarkets(), staleTime: 60 * 60_000, refetchInterval: 60 * 60_000, retry: 1 });

  // Text analysis and macro interpretation only need re-running once a minute.
  const minute = now === null ? null : Math.floor(now / 60_000) * 60_000;
  const pipeline = useMemo(() => (newsQ.data && minute !== null ? processNews(newsQ.data.items, minute) : null), [newsQ.data, minute]);
  const sentiment = useMemo(() => (pipeline && minute !== null && newsQ.data?.configured ? sentimentOverview(pipeline.items, minute) : null), [pipeline, minute, newsQ.data?.configured]);

  const views = useMemo(
    () => (calendarQ.data && now !== null && !(calendarQ.data.error && calendarQ.data.events.length === 0) ? buildEventViews(calendarQ.data.events, now, { feedHasActuals: calendarQ.data.hasActuals }) : null),
    [calendarQ.data, now],
  );

  const calendarError = errorOf(calendarQ, calendarQ.data);
  const newsError = errorOf(newsQ, newsQ.data);
  const calFresh = now === null ? "unavailable" : freshnessOf(calendarQ.data?.dataAt ?? null, now, FRESHNESS_RULES.calendar);
  const newsFresh = now === null ? "unavailable" : freshnessOf(newsQ.data?.dataAt ?? null, now, FRESHNESS_RULES.news);

  const macro = useMemo(() => {
    if (minute === null) return null;
    const m = marketsQ.data;
    const daily = (meta: FeedMeta | undefined) => freshnessOf(meta?.dataAt ?? null, minute, FRESHNESS_RULES.macroDaily);
    const sources: SourceReliability[] = [
      { name: "US Treasury yield curves", tier: "Official · end of day", asOf: m?.yields.rows.at(-1)?.date ?? null, freshness: daily(m?.yields.meta) },
      { name: "ECB reference rates (dollar index)", tier: "Official · daily fixing", asOf: m?.usd.rows.at(-1)?.date ?? null, freshness: daily(m?.usd.meta) },
      { name: "Finnhub headlines", tier: "Aggregated news · keyword-classified", asOf: newsQ.data?.dataAt ?? null, freshness: freshnessOf(newsQ.data?.dataAt ?? null, minute, FRESHNESS_RULES.news) },
      { name: "Forex Factory calendar", tier: "Community-maintained schedule", asOf: calendarQ.data?.dataAt ?? null, freshness: freshnessOf(calendarQ.data?.dataAt ?? null, minute, FRESHNESS_RULES.calendar) },
    ];
    return buildMacroIntelligence({
      nowMs: minute,
      news: pipeline && newsQ.data?.configured ? pipeline.items : null,
      yields: m && m.yields.rows.length ? m.yields.rows : null,
      usd: m && m.usd.rows.length ? m.usd.rows : null,
      events: calendarQ.data && minute !== null ? buildEventViews(calendarQ.data.events, minute, { feedHasActuals: calendarQ.data.hasActuals }) : null,
      sources,
    });
  }, [minute, marketsQ.data, pipeline, newsQ.data, calendarQ.data]);

  const risk = useMemo(
    () =>
      now === null || calendarQ.isPending
        ? null
        : assessEventRisk({ nowMs: now, events: views, calendarError: views ? null : calendarError, coverageEnd: calendarQ.data?.coverageEnd ?? null, newsFreshness: newsFresh }),
    [now, calendarQ.isPending, views, calendarError, calendarQ.data?.coverageEnd, newsFresh],
  );

  return {
    calendar: { data: calendarQ.data, pending: calendarQ.isPending, error: calendarError, views, freshness: calFresh },
    news: { data: newsQ.data, pending: newsQ.isPending, error: newsError, pipeline, freshness: newsFresh },
    macroMarkets: { data: marketsQ.data, pending: marketsQ.isPending, error: marketsQ.error?.message ?? null },
    sentiment,
    macro,
    risk,
  };
}
