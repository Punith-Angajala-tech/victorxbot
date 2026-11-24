/**
 * ArchitectureWorkflowService (pure): the real VICTOR-X processing architecture and the rules
 * that turn live data availability and recorded orchestration events into stage states.
 * Nothing here invents progress — a stage is RUNNING/COMPLETED only when its service produced output.
 */
import type { AppEvent } from "@/lib/events/types";
import type { FeedPhase } from "@/lib/events/market";
import type { PipelineStageId } from "@/lib/orchestration/types";

export type StageState = "WAITING" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED" | "UNAVAILABLE";
export type StageId = "s01" | "s02" | "s03" | "s04" | "s05" | "s06" | "s07" | "s08" | "s09" | "s10";

export interface ArchitectureStage {
  id: StageId;
  number: string;
  title: string;
  purpose: string;
  services: string[];
  inputs: string;
  outputs: string;
  /** Orchestration pipeline stages recorded for this architecture stage. */
  pipeline: PipelineStageId[];
}

export const ARCHITECTURE: ArchitectureStage[] = [
  { id: "s01", number: "01", title: "Market data sources", purpose: "Receives gold-proxy ticks and candle history from the configured providers.", services: ["BinancePaxgProvider (live PAXG/USDT)", "SimulatedProvider (labelled simulator)", "Dukascopy historical loader", "ConnectionManager"], inputs: "WebSocket trades, REST klines", outputs: "Tick (bid/ask/time), Candle (OHLC)", pipeline: [] },
  { id: "s02", number: "02", title: "Ingestion & normalization", purpose: "Normalizes timestamps to UTC, deduplicates ticks and aggregates candles per timeframe.", services: ["MarketDataService", "TickProcessor", "CandleAggregator", "TimestampNormalizer", "useTimeframeData"], inputs: "Raw ticks and klines", outputs: "Completed bars for 1m–4h", pipeline: [] },
  { id: "s03", number: "03", title: "Data validation", purpose: "Rejects invalid, duplicate, out-of-order or stale data before analysis.", services: ["DataValidator", "FeedHealthMonitor", "DataValidationService"], inputs: "Normalized bars and ticks", outputs: "DataReport (quality score, critical issues)", pipeline: ["market-data-quality"] },
  { id: "s04", number: "04", title: "Market regime intelligence", purpose: "Classifies trend, range, volatility and transitional conditions.", services: ["MarketRegimeService"], inputs: "Validated bars", outputs: "MarketRegime", pipeline: ["market-regime"] },
  { id: "s05", number: "05", title: "Four-layer technical analysis", purpose: "Structure, liquidity/price action, indicators and momentum/ticks, combined by confluence.", services: ["MarketStructureEngine", "LiquidityEngine + PriceActionEngine", "TechnicalIndicatorEngine", "MomentumEngine + TickIntelligenceEngine", "ConfluenceEngine"], inputs: "Validated bars, ticks, regime", outputs: "Four LayerOutputs + confluence", pipeline: ["four-layer-analysis"] },
  { id: "s06", number: "06", title: "Quantitative research engine", purpose: "Browser-local experiments and model registry; supplementary evidence only.", services: ["research.worker", "ResearchStore", "Model registry", "researchEvidence()"], inputs: "Historical datasets, causal features", outputs: "ResearchEvidence (influencesDecision: false)", pipeline: ["research-evidence"] },
  { id: "s07", number: "07", title: "Mathematical verification", purpose: "Independently recomputes indicators and checks statistics and data integrity.", services: ["validation/reference", "validation/statistics", "validation/market-integrity"], inputs: "Engine outputs + raw bars", outputs: "Independent validation report", pipeline: ["independent-validation"] },
  { id: "s08", number: "08", title: "Independent signal validation", purpose: "Layer agreement, event risk and signal-quality assurance before any output.", services: ["SignalValidationEngine", "EventRiskService", "Signal quality assurance"], inputs: "Candidate + validation report + event risk", outputs: "Approval status", pipeline: ["economic-event-risk", "signal-quality-assurance"] },
  { id: "s09", number: "09", title: "Signal orchestration", purpose: "Decides LONG, SHORT or NO TRADE and manages the lifecycle; never forces a signal.", services: ["SignalDecisionEngine", "runSignalPipeline", "Lifecycle manager"], inputs: "Approved evidence", outputs: "Decision + lifecycle status", pipeline: ["candidate-generation", "signal-decision", "lifecycle-management"] },
  { id: "s10", number: "10", title: "VICTOR-X output", purpose: "Delivers the result to the dashboard, signal card, history, Natasha and audit records.", services: ["Dashboard", "Signal card", "Active Signals", "Signal History", "NATASHA AI", "Audit records"], inputs: "Saved signal record", outputs: "Account-scoped history", pipeline: ["audit-history"] },
];

export interface StageView {
  state: StageState;
  detail: string;
  updatedAt: number | null;
  source: "live" | "run" | "none";
  errors: string[];
}

export interface LayerView {
  name: string;
  state: StageState;
  detail: string;
}

export interface RecordedRun {
  key: string;
  startedAt: number;
  phase: "running" | "completed" | "failed" | "paused" | "skipped";
  finishedAt: number | null;
  summary: string | null;
  stages: Partial<Record<PipelineStageId, { state: AppEvent["state"]; summary: string; at: number }>>;
}

/** Latest orchestration run reconstructed from AppEventBus history (newest-first input). */
export function latestRecordedRun(events: AppEvent[]): RecordedRun | null {
  const start = events.find((event) => event.type === "signal.run.started");
  if (!start) return null;
  const related = events.filter((event) => event.key === start.key).sort((a, b) => a.timestamp - b.timestamp);
  const run: RecordedRun = { key: start.key, startedAt: start.timestamp, phase: "running", finishedAt: null, summary: null, stages: {} };
  for (const event of related) {
    if (event.type.startsWith("signal.stage.")) {
      const id = event.type.slice("signal.stage.".length) as PipelineStageId;
      run.stages[id] = { state: event.state, summary: event.description ?? "", at: event.timestamp };
    } else if (event.type !== "signal.run.started" && event.type.startsWith("signal.run.")) {
      run.phase = event.type.slice("signal.run.".length) as RecordedRun["phase"];
      run.finishedAt = event.timestamp;
      run.summary = event.description ?? null;
    }
  }
  return run;
}

export interface LiveInputs {
  feedPhase: FeedPhase | null;
  feedLastUpdate: number | null;
  feedSimulated: boolean;
  barsReady: boolean;
  analysis: {
    computedAt: number;
    critical: string[];
    insufficient: string[];
    qualityScore: number;
    regime: string;
    regimeSufficient: boolean;
    regimeReason: string;
    layers: Array<{ name: string; status: "VALID" | "DEGRADED" | "UNAVAILABLE"; dataQuality: number }>;
  } | null;
  research: { entries: number; activeValidated: boolean; evidenceStatus: "provided" | "rejected" | null };
}

function fromRun(stage: ArchitectureStage, run: RecordedRun | null): StageView | null {
  if (!run || stage.pipeline.length === 0) return null;
  const results = stage.pipeline.map((id) => run.stages[id]).filter((r): r is NonNullable<typeof r> => !!r);
  if (results.length === 0) {
    if (run.phase === "running") return { state: "WAITING", detail: "Run started; this stage has not reported yet.", updatedAt: run.startedAt, source: "run", errors: [] };
    return null;
  }
  const at = Math.max(...results.map((r) => r.at));
  const summaries = results.map((r) => r.summary).filter(Boolean);
  if (results.some((r) => r.state === "failed")) return { state: "FAILED", detail: summaries.join(" · "), updatedAt: at, source: "run", errors: summaries };
  if (results.every((r) => r.state === "info")) return { state: "SKIPPED", detail: summaries.join(" · ") || "Skipped by the orchestrator.", updatedAt: at, source: "run", errors: [] };
  const warn = results.some((r) => r.state === "warning");
  return { state: "COMPLETED", detail: `${warn ? "Completed with warnings · " : ""}${summaries.join(" · ")}`, updatedAt: at, source: "run", errors: [] };
}

export function deriveStageViews(live: LiveInputs, run: RecordedRun | null): Record<StageId, StageView> {
  const out = {} as Record<StageId, StageView>;
  const none = (detail: string, state: StageState = "WAITING"): StageView => ({ state, detail, updatedAt: null, source: "none", errors: [] });
  const a = live.analysis;
  for (const stage of ARCHITECTURE) {
    let view: StageView;
    switch (stage.id) {
      case "s01":
        view =
          live.feedPhase === null ? none("Market feed not started.")
          : live.feedPhase === "connecting" ? { state: "WAITING", detail: "Connecting to the provider…", updatedAt: null, source: "live", errors: [] }
          : live.feedPhase === "live" ? { state: "RUNNING", detail: live.feedSimulated ? "Streaming simulated ticks (labelled)." : "Streaming live PAXG/USDT ticks.", updatedAt: live.feedLastUpdate, source: "live", errors: [] }
          : { state: "FAILED", detail: live.feedPhase === "stale" ? "No fresh ticks — data is stale." : "Feed disconnected; reconnecting.", updatedAt: live.feedLastUpdate, source: "live", errors: [live.feedPhase === "stale" ? "Stale market data" : "Disconnected"] };
        break;
      case "s02":
        view = live.feedPhase !== "live" && live.feedPhase !== "stale" ? none("Waiting for incoming ticks.")
          : live.barsReady ? { state: "RUNNING", detail: "Aggregating completed bars for every timeframe.", updatedAt: live.feedLastUpdate, source: "live", errors: [] }
          : { state: "WAITING", detail: "Loading timeframe history.", updatedAt: live.feedLastUpdate, source: "live", errors: [] };
        break;
      case "s03":
        view = !a ? none("No validated input yet.")
          : a.critical.length > 0 ? { state: "FAILED", detail: `${a.critical.length} critical data issue(s).`, updatedAt: a.computedAt, source: "live", errors: a.critical }
          : { state: "COMPLETED", detail: `Quality ${Math.round(a.qualityScore)}/100${a.insufficient.length ? ` · insufficient: ${a.insufficient.join(", ")}` : ""}`, updatedAt: a.computedAt, source: "live", errors: [] };
        break;
      case "s04":
        view = !a ? none("Waiting for validated bars.")
          : a.regimeSufficient ? { state: "COMPLETED", detail: a.regime, updatedAt: a.computedAt, source: "live", errors: [] }
          : { state: "UNAVAILABLE", detail: a.regimeReason, updatedAt: a.computedAt, source: "live", errors: [] };
        break;
      case "s05": {
        if (!a) { view = none("Waiting for validated bars."); break; }
        const valid = a.layers.filter((l) => l.status !== "UNAVAILABLE").length;
        view = valid === 0 ? { state: "UNAVAILABLE", detail: "No layer has the data it requires.", updatedAt: a.computedAt, source: "live", errors: [] }
          : { state: "COMPLETED", detail: `${valid}/4 layers computed`, updatedAt: a.computedAt, source: "live", errors: [] };
        break;
      }
      case "s06":
        view = fromRun(stage, run) ?? (live.research.entries === 0
          ? none("No research models exist in this browser.", "UNAVAILABLE")
          : none(live.research.activeValidated ? "An active validated research model is registered (supplementary only)." : `${live.research.entries} research model(s); none active and validated.`, live.research.activeValidated ? "WAITING" : "UNAVAILABLE"));
        break;
      default:
        view = fromRun(stage, run) ?? none("No analysis run recorded in this session.");
    }
    out[stage.id] = view;
  }
  return out;
}

export function layerViews(live: LiveInputs): LayerView[] {
  const names = ["Market structure", "Liquidity & price action", "Technical indicators", "Momentum & ticks"];
  return names.map((name, i) => {
    const layer = live.analysis?.layers[i];
    if (!layer) return { name, state: "WAITING" as const, detail: "Waiting for analysis." };
    if (layer.status === "UNAVAILABLE") return { name, state: "UNAVAILABLE" as const, detail: "Required inputs unavailable." };
    return { name, state: "COMPLETED" as const, detail: `${layer.status === "DEGRADED" ? "Degraded · " : ""}${Math.round(layer.dataQuality * 100)}% inputs available` };
  });
}

/** A pathway between stages only "flows" when both ends actually produced output. */
export function pathwayActive(from: StageView, to: StageView): boolean {
  const ok = (s: StageState) => s === "RUNNING" || s === "COMPLETED";
  return ok(from.state) && ok(to.state);
}
