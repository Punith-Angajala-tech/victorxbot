import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Activity, AlertTriangle, CircleDot, Cpu, LineChart } from "lucide-react";
import { AppShell } from "@/components/vx/AppShell";
import { ProvenanceBadge } from "@/components/vx/Badges";
import { MarketRibbon } from "@/components/observatory/MarketRibbon";
import { NewsWall } from "@/components/observatory/NewsWall";
import { probeDeviceCapabilities } from "@/lib/entry/device-capabilities";
import { useAppEvents } from "@/hooks/use-app-events";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed } from "@/hooks/use-market-feed";
import { useNow } from "@/hooks/use-now";
import { usePublishMarketEvents } from "@/hooks/use-publish-market-events";
import { useResearchEvidence } from "@/hooks/use-research-evidence";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { MAX_DATA_AGE_MS } from "@/lib/analysis/pipeline";
import { adaptGraphicsTier, chooseGraphicsTier, type GraphicsTier } from "@/lib/entry/graphics-quality";
import { buildEngineInput } from "@/lib/engine/input";
import { analyzeMarket } from "@/lib/engine/SignalGenerationOrchestrator";
import { marketFeedPhase } from "@/lib/events/market";
import { mid } from "@/lib/market/types";
import { ARCHITECTURE, deriveStageViews, latestRecordedRun, layerViews, type StageId, type StageState, type StageView } from "@/lib/observatory/architecture";
import { projectionEvidence } from "@/lib/observatory/projection";
import { buildTickerItems } from "@/lib/observatory/ticker";
import { formatIST } from "@/lib/session";
import { DURATION, EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { lazyWithRecovery } from "@/lib/chunk-reload";

export const Route = createFileRoute("/observatory")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Observatory — Live Architecture & Market Intelligence" },
      { name: "description", content: "Watch VICTOR-X's real processing architecture, verified market ribbon and live gold-related news in one cinematic observatory." },
      { property: "og:title", content: "VICTOR-X Observatory" },
      { property: "og:description", content: "Live architecture stages, verified market prices and Finnhub news — every state backed by real data." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ObservatoryPage,
});

const LazyScene = lazyWithRecovery(() => import("@/components/observatory/ArchitectureScene").then((m) => ({ default: m.ArchitectureScene })));

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const STATE_STYLE: Record<StageState, string> = {
  RUNNING: "border-primary/50 text-primary",
  COMPLETED: "border-bull/40 text-bull",
  FAILED: "border-bear/50 text-bear",
  SKIPPED: "border-warning/40 text-warning",
  WAITING: "border-border text-muted-foreground",
  UNAVAILABLE: "border-border text-muted-foreground/70",
};

function StateChip({ state }: { state: StageState }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider", STATE_STYLE[state])}>{state === "RUNNING" && <span className="size-1.5 animate-pulse rounded-full bg-primary" />}{state}</span>;
}

function ObservatoryPage() {
  const reduceMotion = useReducedMotion();
  const feed = useMarketFeed("paxg");
  const now = useNow(1000);
  const intel = useEconomicIntel(now);
  const timeframes = useTimeframeData("paxg", feed);
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const { evidence, registry } = useResearchEvidence(timeframes, now);
  const events = useAppEvents(200);
  usePublishMarketEvents(feed, now, MAX_DATA_AGE_MS);

  const analysis = useMemo(() => {
    const f = feedRef.current;
    return f && timeframes && now !== null ? analyzeMarket(buildEngineInput(f, timeframes, now)) : null;
    // Recompute once per second, not per tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframes, now]);

  const activeEntry = registry.entries.find((e) => e.modelId === registry.activeId) ?? null;
  const live = useMemo(() => ({
    feedPhase: feed ? marketFeedPhase(feed, now, MAX_DATA_AGE_MS) : null,
    feedLastUpdate: feed?.lastUpdateMs ?? null,
    feedSimulated: feed?.provenance !== "live",
    barsReady: timeframes !== null,
    analysis: analysis ? {
      computedAt: analysis.computedAt,
      critical: analysis.data.critical,
      insufficient: analysis.data.insufficient,
      qualityScore: analysis.data.qualityScore,
      regime: `${analysis.regime.regime}${analysis.regime.volatility ? ` · ${analysis.regime.volatility} volatility` : ""}`,
      regimeSufficient: analysis.regime.sufficient,
      regimeReason: analysis.regime.reason,
      layers: analysis.layers.map((l) => ({ name: l.name, status: l.status, dataQuality: l.dataQuality })),
    } : null,
    research: { entries: registry.entries.length, activeValidated: activeEntry !== null, evidenceStatus: evidence?.status ?? null },
  }), [feed, now, timeframes, analysis, registry.entries.length, activeEntry, evidence?.status]);

  const run = useMemo(() => latestRecordedRun(events), [events]);
  const views = useMemo(() => deriveStageViews(live, run), [live, run]);
  const layers = useMemo(() => layerViews(live), [live]);
  const projection = projectionEvidence(evidence, activeEntry?.periods.test ?? null);

  const ticker = useMemo(() => {
    if (now === null) return [];
    const price = feed?.lastTick ? mid(feed.lastTick) : null;
    const dayAgo = now - 86_400_000;
    const oldest = feed?.candles.find((c) => c.time * 1000 >= dayAgo) ?? feed?.candles[0] ?? null;
    return buildTickerItems({
      now,
      maxLiveAgeMs: MAX_DATA_AGE_MS,
      feed: feed ? { instrument: feed.instrument, price, lastUpdateMs: feed.lastUpdateMs, simulated: feed.provenance !== "live", source: feed.source, oldest: oldest ? { time: oldest.time * 1000, open: oldest.open } : null } : null,
      usd: intel.macroMarkets.data ? { rows: intel.macroMarkets.data.usd.rows, stale: intel.macroMarkets.data.usd.meta.stale } : null,
      yields: intel.macroMarkets.data ? { rows: intel.macroMarkets.data.yields.rows, stale: intel.macroMarkets.data.yields.meta.stale } : null,
    });
  }, [now, feed, intel.macroMarkets.data]);

  const [selected, setSelected] = useState<StageId>("s01");
  const [tier, setTier] = useState<GraphicsTier | null>(null);
  const [sceneError, setSceneError] = useState(false);
  useEffect(() => {
    setTier(chooseGraphicsTier(probeDeviceCapabilities(), "auto", "system"));
  }, []);
  const onFrameMs = useCallback((avg: number, stable: number) => {
    setTier((current) => (current ? adaptGraphicsTier(current, avg, stable) : current));
  }, []);

  const stage = ARCHITECTURE.find((s) => s.id === selected) ?? ARCHITECTURE[0]!;
  const view = views[stage.id];
  const failures = ARCHITECTURE.filter((s) => views[s.id].state === "FAILED");
  const cameraIndex = ARCHITECTURE.findIndex((s) => s.id === selected);

  return (
    <AppShell>
      <main className="mx-auto max-w-[1440px] space-y-8 px-4 pb-16 pt-12 lg:px-8">
        <motion.header initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DURATION.slow, ease: EASE.out }} className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">VICTOR-X Observatory</p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">Live architecture</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Every chamber reflects what its service actually did. Pathways glow only when data really flows between stages.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {feed && <ProvenanceBadge provenance={feed.provenance} />}
            <span className="text-muted-foreground">{feed?.instrument ?? "Connecting"} · not spot XAUUSD</span>
          </div>
        </motion.header>

        <MarketRibbon items={ticker} pending={!feed || intel.macroMarkets.pending} />

        <section aria-labelledby="arch-title" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="glass relative h-[420px] overflow-hidden p-0 sm:h-[520px]">
            <h2 id="arch-title" className="sr-only">Architecture flow</h2>
            {tier === null ? (
              <p className="p-6 text-sm text-muted-foreground">Preparing the observatory…</p>
            ) : tier === "fallback" || sceneError ? (
              <FallbackFlow views={views} selected={selected} onSelect={setSelected} reason={sceneError ? "3D view unavailable on this device." : "Reduced-motion or no 3D support: showing the flat flow."} />
            ) : (
              <SceneBoundary fallback={<FallbackFlow views={views} selected={selected} onSelect={setSelected} reason="3D view failed to start." />}>
                <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading 3D architecture…</p>}>
                  <LazyScene views={views} layers={layers} selected={selected} onSelect={setSelected} tier={tier} onFrameMs={onFrameMs} />
                </Suspense>
              </SceneBoundary>
            )}
            <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full bg-background/70 px-3 py-1 text-[11px] backdrop-blur">
              <CircleDot className="size-3 text-primary" /> Stage {stage.number} of 10 · {tier && tier !== "fallback" ? `${tier} quality` : "flat view"}
            </div>
            <button type="button" className="sr-only" onClick={() => setSceneError(true)}>Use flat architecture view</button>
          </div>

          <motion.aside key={stage.id} initial={reduceMotion ? false : { opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: DURATION.base, ease: EASE.out }} className="glass space-y-4 p-5" aria-live="polite">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="num text-xs font-semibold text-primary">STAGE {stage.number}</p>
                <h3 className="font-display text-lg font-semibold">{stage.title}</h3>
              </div>
              <StateChip state={view.state} />
            </div>
            <p className="text-sm text-muted-foreground">{stage.purpose}</p>
            <StageFacts view={view} />
            <dl className="space-y-2 text-xs">
              <div><dt className="text-muted-foreground">Inputs</dt><dd>{stage.inputs}</dd></div>
              <div><dt className="text-muted-foreground">Outputs</dt><dd>{stage.outputs}</dd></div>
              <div><dt className="text-muted-foreground">Services</dt><dd><ul className="mt-1 flex flex-wrap gap-1">{stage.services.map((s) => <li key={s} className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[10px]">{s}</li>)}</ul></dd></div>
            </dl>
            {stage.id === "s05" && (
              <ul className="grid grid-cols-2 gap-2">
                {layers.map((l) => (
                  <li key={l.name} className="rounded-xl border border-border p-2">
                    <p className="text-[11px] font-medium">{l.name}</p>
                    <div className="mt-1"><StateChip state={l.state} /></div>
                    <p className="mt-1 text-[10px] text-muted-foreground">{l.detail}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <button type="button" className="flex-1 rounded-xl border border-border py-2 text-xs disabled:opacity-40" disabled={cameraIndex <= 0} onClick={() => setSelected(ARCHITECTURE[cameraIndex - 1]!.id)}>← Previous</button>
              <button type="button" className="flex-1 rounded-xl border border-border py-2 text-xs disabled:opacity-40" disabled={cameraIndex >= ARCHITECTURE.length - 1} onClick={() => setSelected(ARCHITECTURE[cameraIndex + 1]!.id)}>Next →</button>
            </div>
          </motion.aside>
        </section>

        <nav aria-label="Architecture stages" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {ARCHITECTURE.map((s) => (
            <button key={s.id} type="button" onClick={() => setSelected(s.id)} aria-current={s.id === selected || undefined} className={cn("shrink-0 rounded-xl border px-3 py-2 text-left transition-colors", s.id === selected ? "border-primary/60 bg-primary/10" : "border-border hover:border-foreground/30")}>
              <span className="num block text-[10px] text-muted-foreground">{s.number}</span>
              <span className="block text-xs font-medium">{s.title}</span>
              <span className="mt-1 block"><StateChip state={views[s.id].state} /></span>
            </button>
          ))}
        </nav>

        <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
          <section className="glass space-y-3 p-5" aria-labelledby="health-title">
            <h2 id="health-title" className="flex items-center gap-2 font-display text-base font-semibold"><Activity className="size-4 text-primary" />System health</h2>
            <HealthRow label="Market feed" value={live.feedPhase ?? "not started"} tone={live.feedPhase === "live" ? "good" : live.feedPhase === "connecting" ? "idle" : "bad"} />
            <HealthRow label="Data quality" value={analysis ? `${Math.round(analysis.data.qualityScore)}/100` : "—"} tone={analysis && analysis.data.critical.length === 0 ? "good" : analysis ? "bad" : "idle"} />
            <HealthRow label="News (Finnhub)" value={intel.news.freshness} tone={intel.news.freshness === "fresh" ? "good" : intel.news.freshness === "unavailable" ? "bad" : "idle"} />
            <HealthRow label="Last analysis run" value={run ? `${run.phase} · ${formatIST(run.startedAt, { hour: "2-digit", minute: "2-digit", hour12: false })} IST` : "none this session"} tone={run?.phase === "completed" ? "good" : run?.phase === "failed" ? "bad" : "idle"} />
            {failures.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-bear/30 bg-bear/5 p-3 text-xs">
                {failures.map((s) => <li key={s.id} className="flex gap-2"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-bear" />Stage {s.number}: {views[s.id].detail}</li>)}
              </ul>
            )}
          </section>
          <section className="glass space-y-3 p-5" aria-labelledby="proj-title">
            <h2 id="proj-title" className="flex items-center gap-2 font-display text-base font-semibold"><LineChart className="size-4 text-primary" />Projection evidence</h2>
            {projection.status === "INSUFFICIENT" ? (
              <>
                <p className="text-sm font-semibold">INSUFFICIENT VALIDATED PROJECTION DATA</p>
                <p className="text-xs text-muted-foreground">{projection.reason}</p>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold uppercase tracking-wider text-warning">Model-generated research estimate</p>
                <p className="text-sm">{projection.model} · v{projection.version} · horizon {projection.horizon}</p>
                <p className="num text-sm">{projection.direction ?? "No direction"}{projection.probabilityUp !== null ? ` · P(up) ${(projection.probabilityUp * 100).toFixed(1)}%` : ""}</p>
                {projection.evaluationPeriod && <p className="num text-[11px] text-muted-foreground">Held-out test: {formatIST(projection.evaluationPeriod[0], { day: "2-digit", month: "short", year: "numeric" })} → {formatIST(projection.evaluationPeriod[1], { day: "2-digit", month: "short", year: "numeric" })}</p>}
                <p className="text-[11px] text-muted-foreground">{projection.note}</p>
              </>
            )}
          </section>
          <section className="glass space-y-3 p-5" aria-labelledby="activity-title">
            <h2 id="activity-title" className="flex items-center gap-2 font-display text-base font-semibold"><Cpu className="size-4 text-primary" />Recorded events</h2>
            {events.length === 0 ? <p className="text-xs text-muted-foreground">No events yet in this session.</p> : (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto text-xs">
                {events.slice(0, 30).map((e) => (
                  <li key={e.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate"><span className="text-muted-foreground">{e.source} ·</span> {e.title}</span>
                    <span className="num shrink-0 text-[10px] text-muted-foreground">{formatIST(e.timestamp, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <NewsWall items={intel.news.pipeline?.items ?? null} pending={intel.news.pending} error={intel.news.error} freshness={intel.news.freshness} />
      </main>
    </AppShell>
  );
}

function StageFacts({ view }: { view: StageView }) {
  return (
    <div className="rounded-xl border border-border bg-background/50 p-3 text-xs">
      <p>{view.detail}</p>
      <p className="num mt-1 text-[10px] text-muted-foreground">
        {view.updatedAt ? `Updated ${formatIST(view.updatedAt, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST` : "No update recorded"} · {view.source === "live" ? "live computation" : view.source === "run" ? "last recorded run" : "no data"}
      </p>
    </div>
  );
}

function HealthRow({ label, value, tone }: { label: string; value: string; tone: "good" | "bad" | "idle" }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("num font-medium first-letter:uppercase", tone === "good" ? "text-bull" : tone === "bad" ? "text-bear" : "text-muted-foreground")}>{value}</span>
    </div>
  );
}

function FallbackFlow({ views, selected, onSelect, reason }: { views: Record<StageId, StageView>; selected: StageId; onSelect: (id: StageId) => void; reason: string }) {
  return (
    <div className="h-full overflow-y-auto p-5">
      <p className="mb-3 text-[11px] text-muted-foreground">{reason}</p>
      <ol className="grid gap-2 sm:grid-cols-2">
        {ARCHITECTURE.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onSelect(s.id)} className={cn("flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs", s.id === selected ? "border-primary/60 bg-primary/10" : "border-border")}>
              <span><span className="num text-muted-foreground">{s.number}</span> {s.title}</span>
              <StateChip state={views[s.id].state} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
