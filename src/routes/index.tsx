import { createFileRoute } from "@tanstack/react-router";
import { CandlestickChart } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlgorithmGrid } from "@/components/vx/AlgorithmGrid";
import { AppShell } from "@/components/vx/AppShell";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { ANALYSIS_STEPS, DynamicIsland, type IslandState } from "@/components/vx/DynamicIsland";
import { EconomicCalendar } from "@/components/vx/EconomicCalendar";
import { HealthTimer } from "@/components/vx/HealthTimer";
import { IntelligenceStatus } from "@/components/vx/IntelligenceStatus";
import { MarketChart } from "@/components/vx/MarketChart";
import { MarketStatusCard } from "@/components/vx/MarketStatusCard";
import { NewsSentiment } from "@/components/vx/NewsSentiment";
import { Panel, Skeleton } from "@/components/vx/Panel";
import { SessionCountdown } from "@/components/vx/SessionCountdown";
import { SignalPanel } from "@/components/vx/SignalPanel";
import { VolatilityCard } from "@/components/vx/VolatilityCard";
import { useMarketFeed } from "@/hooks/use-market-feed";
import { useNow } from "@/hooks/use-now";
import { MAX_DATA_AGE_MS, computeLayers, runAnalysis, type AnalysisResult } from "@/lib/analysis/pipeline";
import { buildSampleCalendar, nearestHighImpact, type EconomicEvent } from "@/lib/calendar";
import { fmtDuration } from "@/lib/format";
import { evaluateHealth, type HealthCheck } from "@/lib/health";
import { mid } from "@/lib/market/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "VICTOR-X — XAUUSD Market Intelligence Dashboard" },
      {
        name: "description",
        content: "Four-layer XAUUSD research dashboard: regime filter, liquidity sweeps, VWAP/EMA confluence and tick velocity, with transparent data provenance.",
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
  const feed = useMarketFeed();
  const now = useNow(1000);
  const [events, setEvents] = useState<EconomicEvent[] | null>(null);
  const [cooldownMin, setCooldownMin] = useState(5);
  const [history, setHistory] = useState<AnalysisResult[]>([]);
  const [step, setStep] = useState(-1);
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  const [booting, setBooting] = useState(true);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const runTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    setEvents(buildSampleCalendar(Date.now()));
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
      if (f) {
        const result = runAnalysis({
          candles1m: f.candles,
          ticks: f.ticks,
          spread: f.lastTick ? f.lastTick.ask - f.lastTick.bid : 0,
          nowMs: Date.now(),
          lastUpdateMs: f.lastUpdateMs,
          provenance: f.provenance,
          source: f.source,
        });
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
    islandDetail = history[0]?.direction === "neutral" ? "No consensus" : history[0]?.direction;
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
        <DynamicIsland state={island} detail={islandDetail} price={price} step={step >= 0 ? step : undefined} />

        <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">Market intelligence</h1>
            <p className="mt-1 text-sm text-muted-foreground">XAUUSD · four-layer research pipeline · primary window 7–10 PM IST</p>
          </div>
          <Tag tone="warn">Simulated data mode · live feeds not connected</Tag>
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
            <Panel title="Market chart · XAUUSD" icon={CandlestickChart} action={feed && <ProvenanceBadge provenance={feed.provenance} />} className="h-full min-h-[440px]">
              {feed ? <MarketChart candles={feed.candles} vwapAnchor={layers?.C.data.vwapAnchor ?? null} /> : <Skeleton className="h-[360px]" />}
            </Panel>
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4 lg:row-span-2">
            <SignalPanel
              result={history[0] ?? null}
              history={history}
              now={now}
              running={step >= 0}
              canRun={!!health?.ready}
              blockReason={step >= 0 ? null : blockReason}
              onRun={run}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-8">
            <AlgorithmGrid layers={layers} />
          </div>

          <div className="min-w-0 *:h-full lg:col-span-8">
            <EconomicCalendar events={events} now={now} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <HealthTimer health={health} cooldownMin={cooldownMin} onCooldownChange={setCooldownMin} />
          </div>

          <div className="min-w-0 *:h-full lg:col-span-5">
            <VolatilityCard regime={layers?.A.data ?? null} price={price} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-7">
            <NewsSentiment />
          </div>
        </div>

        <p className="mt-8 text-center text-[11px] text-muted-foreground">
          VICTOR-X is a research tool. Prices, calendar and news shown here are simulated or sample data. No orders are executed. Not financial advice.
        </p>
      </main>
    </AppShell>
  );
}
