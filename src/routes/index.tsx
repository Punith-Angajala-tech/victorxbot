import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlgorithmGrid } from "@/components/vx/AlgorithmGrid";
import { AppShell } from "@/components/vx/AppShell";
import { Tag } from "@/components/vx/Badges";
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
import { SchedulerMonitor } from "@/components/vx/SchedulerMonitor";
import { SignalLifecycleMonitor } from "@/components/vx/SignalLifecycleMonitor";
import { SessionCountdown } from "@/components/vx/SessionCountdown";
import { SignalPanel } from "@/components/vx/SignalPanel";
import { ScalperPanel } from "@/components/vx/ScalperPanel";
import { SignalModeSelector } from "@/components/vx/SignalModeSelector";
import { useScalperSignal } from "@/hooks/use-scalper-signal";
import { readSignalMode, writeSignalMode, type SignalMode } from "@/lib/engine/scalper/mode";
import { VolatilityCard } from "@/components/vx/VolatilityCard";
import { NatashaLauncher } from "@/components/vx/NatashaAssistant";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed, type FeedSource } from "@/hooks/use-market-feed";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { useResearchEvidence } from "@/hooks/use-research-evidence";
import { useNow } from "@/hooks/use-now";
import { usePublishMarketEvents } from "@/hooks/use-publish-market-events";
import { publishAppEvent } from "@/lib/events/bus";
import { useSignalOrchestration } from "@/hooks/use-signal-orchestration";
import { MAX_DATA_AGE_MS, computeLayers } from "@/lib/analysis/pipeline";
import { DEFAULT_CONFIG } from "@/lib/engine/config";
import { buildEngineInput } from "@/lib/engine/input";
import { analyzeMarket } from "@/lib/engine/SignalGenerationOrchestrator";
import { nearestHighImpact } from "@/lib/calendar";
import { fmtDuration } from "@/lib/format";
import { evaluateHealth } from "@/lib/health";
import { mid } from "@/lib/market/types";
import { marketStructureSignature } from "@/lib/orchestration/monitoring";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "VICTOR-X — XAUUSD Market Intelligence Dashboard" },
      {
        name: "description",
        content:
          "XAUUSD four-layer signal engine: market structure, liquidity and price action, indicator confluence and tick momentum — LONG, SHORT or NO TRADE with every rule explained.",
      },
      { property: "og:title", content: "VICTOR-X — XAUUSD Market Intelligence" },
      {
        property: "og:description",
        content:
          "Institutional-style gold market research with independent algorithm validation and a signal health timer.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

const NEWS_BUFFER_MS = 30 * 60 * 1000;

function sessionLabel(startMinute: number, endMinute: number, timeZone: string): string {
  const format = (minute: number) =>
    `${Math.floor(minute / 60)
      .toString()
      .padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
  return `${format(startMinute)}–${format(endMinute)} ${timeZone}`;
}

function Dashboard() {
  const [feedSource, setFeedSource] = useState<FeedSource>("paxg");
  const feed = useMarketFeed(feedSource);
  const now = useNow(1000);
  const intel = useEconomicIntel(now);
  const calendar = intel.calendar;
  const events = calendar.views;
  const [cooldownMin, setCooldownMin] = useState(5);
  const [cooldownError, setCooldownError] = useState<string | null>(null);
  const timeframes = useTimeframeData(feedSource, feed);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const { evidence: research } = useResearchEvidence(timeframes, now);

  usePublishMarketEvents(feed, now, MAX_DATA_AGE_MS);

  const spread = feed?.lastTick ? feed.lastTick.ask - feed.lastTick.bid : 0;
  const layers = useMemo(
    () =>
      feed
        ? computeLayers({
            candles1m: feed.candles,
            ticks: feed.ticks,
            spread,
            nowMs: feed.lastUpdateMs ?? Date.now(),
          })
        : null,
    [feed, spread],
  );

  // Live engine view, recomputed once per second from the latest feed — not on every tick.
  const liveAnalysis = useMemo(() => {
    const f = feedRef.current;
    return f && timeframes && now !== null
      ? analyzeMarket(buildEngineInput(f, timeframes, now))
      : null;
  }, [timeframes, now]);

  const orchestration = useSignalOrchestration({
    feed,
    timeframes,
    now,
    eventRisk: intel.risk,
    researchEvidence: research,
    currentRegime: liveAnalysis?.regime.regime ?? null,
    currentVolatility: liveAnalysis?.regime.volatility ?? null,
    currentStructure: liveAnalysis ? marketStructureSignature(liveAnalysis.structure) : null,
  });
  const scalper = useScalperSignal({ feed, timeframes, eventRisk: intel.risk });
  const [mode, setMode] = useState<SignalMode>("STANDARD");
  useEffect(() => setMode(readSignalMode()), []);
  const changeMode = (m: SignalMode) => {
    setMode(m);
    writeSignalMode(m);
  };
  const history = orchestration.recentAnalyses;
  const configuredSession = orchestration.settings
    ? sessionLabel(
        orchestration.settings.sessionStartMinute,
        orchestration.settings.sessionEndMinute,
        orchestration.settings.timeZone,
      )
    : "7–10 PM IST";
  const step = orchestration.running ? 0 : -1;

  useEffect(() => {
    const seconds = orchestration.settings?.cooldownSeconds;
    if (seconds !== undefined) setCooldownMin(Math.round(seconds / 60));
  }, [orchestration.settings?.cooldownSeconds]);

  const changeCooldown = (minutes: number) => {
    setCooldownMin(minutes);
    setCooldownError(null);
    if (orchestration.settings) {
      void orchestration
        .saveSettings({ ...orchestration.settings, cooldownSeconds: minutes * 60 })
        .catch(() => setCooldownError("Cooldown setting could not be saved."));
    }
  };

  const nearest = events && now !== null ? nearestHighImpact(events, now) : null;
  const dataAgeMs =
    feed?.lastUpdateMs != null && now !== null ? Math.max(0, now - feed.lastUpdateMs) : null;
  const health =
    now !== null && feed
      ? evaluateHealth({
          nowMs: now,
          cooldownMs: cooldownMin * 60_000,
          lastAnalysisAt: orchestration.lastAnalysisAt
            ? Date.parse(orchestration.lastAnalysisAt)
            : (history[0]?.createdAt ?? null),
          lastAnalysisComplete: step < 0,
          dataAgeMs,
          maxDataAgeMs: MAX_DATA_AGE_MS,
          msToHighImpactEvent: nearest?.msTo ?? null,
          newsBufferMs: NEWS_BUFFER_MS,
          volatility: layers?.A.data.volatility ?? null,
        })
      : null;

  const nearestKey = nearest && nearest.msTo > 0 && nearest.msTo <= NEWS_BUFFER_MS ? nearest.event.id : null;
  useEffect(() => {
    if (!nearestKey || !nearest) return;
    publishAppEvent({
      id: `news-window:${nearestKey}`,
      key: "market.news-window",
      type: "market.event_risk.window",
      category: "market",
      source: "EventRiskMonitor",
      title: "High-impact news ahead",
      state: "warning",
      description: `${nearest.event.name} in ${fmtDuration(nearest.msTo)}`,
    });
    // Publish once per event window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearestKey]);

  const failing = health?.checks.filter((c) => !c.ok) ?? [];
  const blockReason = !health
    ? "Waiting for market data…"
    : failing.length
      ? `Waiting on: ${failing.map((c) => c.label).join(", ")}.`
      : null;
  const price = feed?.lastTick ? mid(feed.lastTick) : null;

  return (
    <AppShell>
      <main className="mx-auto max-w-[1440px] px-4 pt-3 pb-12 lg:px-8">
        <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              Market intelligence
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              XAUUSD · four-layer signal engine · analysis window {configuredSession}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tag
              tone={feed?.provenance === "live" ? "bull" : "warn"}
              dot={feed?.provenance === "live" && feed.connected}
            >
              {feed?.provenance === "live"
                ? `Live · ${feed.instrument} gold proxy`
                : "Simulated prices"}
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
            <div className="flex h-full flex-col gap-3">
              <SignalModeSelector mode={mode} onChange={changeMode} disabled={scalper.running || step >= 0} />
              <div className="min-h-0 flex-1 *:h-full">
              {mode === "STANDARD" ? (
              <SignalPanel
                result={history[0] ?? null}
                history={history}
                running={step >= 0}
                canRun={!!health?.ready && !!orchestration.user && !!orchestration.settings}
                blockReason={
                  step >= 0
                    ? null
                    : !orchestration.user
                      ? "Sign in to save signal history and scheduler settings."
                      : (orchestration.error ?? blockReason)
                }
                lifecycleStatus={orchestration.result?.recommendedStatus ?? null}
                onRun={() => void orchestration.runManual(!!health?.ready)}
                research={research}
              />
              ) : (
                <ScalperPanel
                  running={scalper.running}
                  stages={scalper.stages}
                  result={scalper.result}
                  saveState={scalper.saveState}
                  error={scalper.error}
                  canRun={!!timeframes && !!feed}
                  blockReason={!scalper.signedIn ? "Sign in to save Scalper signals to your history." : null}
                  onGenerate={() => void scalper.generate()}
                  onCancel={scalper.cancel}
                />
              )}
              </div>
            </div>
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
            <HealthTimer
              health={health}
              cooldownMin={cooldownMin}
              onCooldownChange={changeCooldown}
            />
            {cooldownError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {cooldownError}
              </p>
            )}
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
          <h2 className="font-display text-xl font-semibold tracking-tight">
            Economic intelligence
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Calendar risk, news sentiment and the dollar–yield backdrop for gold. Descriptive
            research only — none of this triggers a signal.
          </p>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="min-w-0 *:h-full lg:col-span-4">
            <EventRiskMonitor risk={intel.risk} now={now} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <EventCountdown events={events} now={now} error={calendar.error} />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <GoldSentimentOverview
              overview={intel.sentiment}
              freshness={intel.news.freshness}
              error={intel.news.error}
              pending={intel.news.pending}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-8">
            <MacroIntelligencePanel
              macro={intel.macro}
              markets={intel.macroMarkets.data}
              pending={intel.macroMarkets.pending}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-4">
            <ProviderHealthPanel intel={intel} feed={feed} now={now} />
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="min-w-0 *:h-full lg:col-span-6">
            <SchedulerMonitor
              settings={orchestration.settings}
              decision={orchestration.scheduleDecision}
              now={now}
              lastAnalysisAt={orchestration.lastAnalysisAt}
              realtimeState={orchestration.realtimeState}
              signedIn={!!orchestration.user}
              onSave={orchestration.saveSettings}
            />
          </div>
          <div className="min-w-0 *:h-full lg:col-span-6">
            <SignalLifecycleMonitor
              signedIn={!!orchestration.user}
              signals={orchestration.signals}
              notifications={orchestration.notifications}
              events={orchestration.events}
              feed={feed}
              now={now}
              realtimeState={orchestration.realtimeState}
            />
          </div>
        </div>

        <p className="mt-8 text-center text-[11px] text-muted-foreground">
          VICTOR-X is a research tool. Live prices are Binance PAXG/USDT, a gold-backed token that
          tracks but is not spot XAUUSD. Calendar: Forex Factory. News: Finnhub. Yields: US
          Treasury. Dollar index: computed from ECB reference rates. No orders are executed. Not
          financial advice.
        </p>
      </main>
      <NatashaLauncher />
    </AppShell>
  );
}
