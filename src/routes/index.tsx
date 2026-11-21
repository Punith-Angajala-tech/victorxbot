import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlgorithmGrid } from "@/components/vx/AlgorithmGrid";
import { AppShell } from "@/components/vx/AppShell";
import { Tag } from "@/components/vx/Badges";
import { ANALYSIS_STEPS, DynamicIsland, type IslandState } from "@/components/vx/DynamicIsland";
import { EconomicCalendar } from "@/components/vx/EconomicCalendar";
import { EventCountdown } from "@/components/vx/EventCountdown";
import { EventRiskMonitor } from "@/components/vx/EventRiskMonitor";
import { GoldSentimentOverview } from "@/components/vx/GoldSentimentOverview";
import { HealthTimer } from "@/components/vx/HealthTimer";
import { IntelligenceStatus } from "@/components/vx/IntelligenceStatus";
import { ChartPanel } from "@/components/vx/ChartPanel";
import { Segmented } from "@/components/vx/MarketChart";
import { MacroIntelligencePanel } from "@/components/vx/MacroIntelligencePanel";
import { MarketStatusCard } from "@/components/vx/MarketStatusCard";
import { NewsSentiment } from "@/components/vx/NewsSentiment";
import { ProviderHealthPanel } from "@/components/vx/ProviderHealthPanel";
import { SessionCountdown } from "@/components/vx/SessionCountdown";
import { SignalPanel } from "@/components/vx/SignalPanel";
import { VolatilityCard } from "@/components/vx/VolatilityCard";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed, type FeedSource } from "@/hooks/use-market-feed";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { useResearchEvidence } from "@/hooks/use-research-evidence";
import { useNow } from "@/hooks/use-now";
import { MAX_DATA_AGE_MS, computeLayers } from "@/lib/analysis/pipeline";
import { DEFAULT_CONFIG } from "@/lib/engine/config";
import { buildEngineInput } from "@/lib/engine/input";
import { analyzeMarket, generateSignal, toPrior, type SignalAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import { nearestHighImpact } from "@/lib/calendar";
import { fmtDuration } from "@/lib/format";
import { evaluateHealth, type HealthCheck } from "@/lib/health";
import { mid } from "@/lib/market/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "VICTOR-X — XAUUSD Market Intelligence Dashboard" },
      {
        name: "description",
        content: "XAUUSD four-layer signal engine: market structure, liquidity and price action, indicator confluence and tick momentum — LONG, SHORT or NO TRADE with every rule explained.",
      },
      { property: "og:title", content: "VICTOR-X — XAUUSD Market Intelligence" },
      { property: "og:description", content: "Institutional-style gold market research with independent algorithm validation and a signal health timer." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

const NEWS_BUFFER_MS = 30 * 60 * 1000;
const STEP_MS = 750;
const BLOCKER_LABEL: Record<HealthCheck["id"], string> = {
  cooldown: "cooldown",
  previous: "current analysis to finish",
  freshness: "fresh market data",
  news: "high-impact news buffer",
  volatility: "volatility to normalise",
};

function Dashboard() {
  const [feedSource, setFeedSource] = useState<FeedSource>("paxg");
  const feed = useMarketFeed(feedSource);
  const now = useNow(1000);
  const intel = useEconomicIntel(now);
  const calendar = intel.calendar;
  const events = calendar.views;
  const [cooldownMin, setCooldownMin] = useState(5);
  const [history, setHistory] = useState<SignalAnalysis[]>([]);
  const [step, setStep] = useState(-1);
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  const [booting, setBooting] = useState(true);
  const timeframes = useTimeframeData(feedSource, feed);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const { evidence: research } = useResearchEvidence(timeframes, now);
  const tfRef = useRef(timeframes);
  tfRef.current = timeframes;
  const historyRef = useRef(history);
  historyRef.current = history;
  const runTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setBooting(false), 1400);
    return () => {
      clearTimeout(t);
      if (runTimer.current) clearInterval(runTimer.current);
    };
  }, []);

  const spread = feed?.lastTick ? feed.lastTick.ask - feed.lastTick.bid : 0;
  const layers = useMemo(
    () =>
      feed
        ? computeLayers({ candles1m: feed.candles, ticks: feed.ticks, spread, nowMs: feed.lastUpdateMs ?? Date.now() })
        : null,
    [feed, spread],
  );

  // Live engine view, recomputed once per second from the latest feed — not on every tick.
  const liveAnalysis = useMemo(() => {
    const f = feedRef.current;
    return f && timeframes && now !== null ? analyzeMarket(buildEngineInput(f, timeframes, now)) : null;
  }, [timeframes, now]);

  const nearest = events && now !== null ? nearestHighImpact(events, now) : null;
  const dataAgeMs = feed?.lastUpdateMs != null && now !== null ? Math.max(0, now - feed.lastUpdateMs) : null;
  const health =
    now !== null && feed
      ? evaluateHealth({
          nowMs: now,
          cooldownMs: cooldownMin * 60_000,
          lastAnalysisAt: history[0]?.createdAt ?? null,
          lastAnalysisComplete: step < 0,
          dataAgeMs,
          maxDataAgeMs: MAX_DATA_AGE_MS,
          msToHighImpactEvent: nearest?.msTo ?? null,
          newsBufferMs: NEWS_BUFFER_MS,
          volatility: layers?.A.data.volatility ?? null,
        })
      : null;

  const run = () => {
    if (step >= 0 || !health?.ready) return;
    let i = 0;
    setStep(0);
    runTimer.current = setInterval(() => {
      i++;
      if (i < ANALYSIS_STEPS.length) {
        setStep(i);
        return;
      }
      if (runTimer.current) clearInterval(runTimer.current);
      const f = feedRef.current;
      const tf = tfRef.current;
      if (f && tf) {
        // The data snapshot is taken now, at the end of the run; rules decide, never the click.
        const result = generateSignal(buildEngineInput(f, tf, Date.now()), DEFAULT_CONFIG, historyRef.current.map(toPrior));
        setHistory((h) => [result, ...h].slice(0, 20));
      }
      setStep(-1);
      setCompletedAt(Date.now());
    }, STEP_MS);
  };

  let island: IslandState = "idle";
  let islandDetail: string | undefined;
  if (step >= 0) island = ANALYSIS_STEPS[step] ?? "scanning";
  else if (booting || !feed) island = "sync";
  else if (dataAgeMs !== null && dataAgeMs > MAX_DATA_AGE_MS) island = "warning";
  else if (completedAt !== null && now !== null && now - completedAt < 5000) {
    island = "completed";
    islandDetail = history[0]?.signal;
  } else if (nearest && nearest.msTo > 0 && nearest.msTo <= NEWS_BUFFER_MS) {
    island = "news";
    islandDetail = fmtDuration(nearest.msTo);
  }

  const failing = health?.checks.filter((c) => !c.ok) ?? [];
  const blockReason = !health
    ? "Waiting for market data…"
    : failing.length
      ? `Waiting on: ${failing.map((c) => BLOCKER_LABEL[c.id]).join(", ")}.`
      : null;
  const price = feed?.lastTick ? mid(feed.lastTick) : null;

  return (
    <AppShell>
      <main className="mx-auto max-w-[1440px] px-4 pt-3 pb-12 lg:px-8">
        <DynamicIsland state={island} detail={islandDetail} price={price} step={step >= 0 ? step : undefined} symbol={feed && feed.instrument !== "XAUUSD" ? "PAXG" : "XAU"} />

        <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">Market intelligence</h1>
            <p className="mt-1 text-sm text-muted-foreground">XAUUSD · four-layer signal engine · primary window 7–10 PM IST</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone={feed?.provenance === "live" ? "bull" : "warn"} dot={feed?.provenance === "live" && feed.connected}>
              {feed?.provenance === "live" ? `Live · ${feed.instrument} gold proxy` : "Simulated prices"}
            </Tag>
            <Segmented
              label="Price feed"
              value={feedSource}
              onChange={setFeedSource}
              options={[
                { value: "paxg", label: "Live PAXG" },
                { value: "simulated", label: "Simulator" },
              ]}
            />
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="min-w-0 *:h-full lg:col-span-4">
            <MarketStatusCard feed={feed} now={now} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <SessionCountdown now={now} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <IntelligenceStatus feed={feed} now={now} />
          </div>

          <div className="min-w-0 *:h-full lg:col-span-8">
<ChartPanel feed={feed} vwapAnchor={layers?.C.data.vwapAnchor ?? null} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4 lg:row-span-2">
            <SignalPanel
              result={history[0] ?? null}
              history={history}
              running={step >= 0}
              canRun={!!health?.ready}
              blockReason={step >= 0 ? null : blockReason}
              onRun={run}
              research={research}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-8">
            <AlgorithmGrid analysis={liveAnalysis} />
          </div>

          <div className="min-w-0 *:h-full lg:col-span-8">
            <EconomicCalendar
              events={events}
              now={now}
              source={calendar.data?.source ?? null}
              error={calendar.error}
              report={calendar.data?.report ?? null}
              freshness={calendar.freshness}
              retrievedAt={calendar.data?.dataAt ?? null}
              hasActuals={calendar.data?.hasActuals ?? false}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <HealthTimer health={health} cooldownMin={cooldownMin} onCooldownChange={setCooldownMin} />
          </div>

          <div className="min-w-0 *:h-full lg:col-span-5">
            <VolatilityCard regime={layers?.A.data ?? null} price={price} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-7">
            <NewsSentiment
              now={now}
              pipeline={intel.news.pipeline}
              pending={intel.news.pending}
              error={intel.news.error}
              freshness={intel.news.freshness}
              retrievedAt={intel.news.data?.dataAt ?? null}
            />
          </div>
        </div>

        <div className="mt-10">
          <h2 className="font-display text-xl font-semibold tracking-tight">Economic intelligence</h2>
          <p className="mt-1 text-sm text-muted-foreground">Calendar risk, news sentiment and the dollar–yield backdrop for gold. Descriptive research only — none of this triggers a signal.</p>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="min-w-0 *:h-full lg:col-span-4">
            <EventRiskMonitor risk={intel.risk} now={now} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <EventCountdown events={events} now={now} error={calendar.error} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <GoldSentimentOverview overview={intel.sentiment} freshness={intel.news.freshness} error={intel.news.error} pending={intel.news.pending} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-8">
            <MacroIntelligencePanel macro={intel.macro} markets={intel.macroMarkets.data} pending={intel.macroMarkets.pending} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <ProviderHealthPanel intel={intel} feed={feed} now={now} />
          </div>
        </div>

        <p className="mt-8 text-center text-[11px] text-muted-foreground">
          VICTOR-X is a research tool. Live prices are Binance PAXG/USDT, a gold-backed token that tracks but is not spot XAUUSD. Calendar: Forex Factory. News: Finnhub. Yields: US Treasury. Dollar index: computed from ECB reference rates. No orders are executed. Not financial advice.
        </p>
      </main>
    </AppShell>
  );
}
