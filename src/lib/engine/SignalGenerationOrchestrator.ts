import type { Provenance } from "../market/types";
import { DEFAULT_CONFIG, ENGINE_VERSION, type EngineConfig } from "./config";
import { computeConfluence, type ConfluenceResult } from "./ConfluenceEngine";
import { buildDataReport, type DataReport } from "./DataValidationService";
import { buildIndicatorLayer, buildLiquidityLayer, buildMomentumLayer, buildStructureLayer, type LiquidityLayerData, type MomentumLayerData } from "./layers";
import { analyzeLiquidity } from "./LiquidityEngine";
import { detectRegime, type MarketRegime } from "./MarketRegimeService";
import { analyzeStructure, type MultiTimeframeStructure } from "./MarketStructureEngine";
import { analyzeMomentum } from "./MomentumEngine";
import { analyzePriceAction } from "./PriceActionEngine";
import { calculateLevels, type LevelSet } from "./PriceLevelCalculationService";
import { fnv1a } from "./scoring";
import { evaluateSessionFilter, type SessionFilterResult } from "./SessionFilterService";
import { decideSignal, type Decision, type SignalOutcome } from "./SignalDecisionEngine";
import { validateSignal, type PriorSignal, type ValidationResult } from "./SignalValidationEngine";
import { computeIndicators, type IndicatorSet } from "./TechnicalIndicatorEngine";
import { analyzeTicks } from "./TickIntelligenceEngine";
import { TIMEFRAMES, type EngineInput, type LayerOutput, type Timeframe } from "./types";

export interface MarketAnalysis {
  computedAt: number;
  reference: number | null;
  data: DataReport;
  structure: MultiTimeframeStructure;
  regime: MarketRegime;
  indicators: IndicatorSet;
  session: SessionFilterResult;
  layers: [LayerOutput<MultiTimeframeStructure>, LayerOutput<LiquidityLayerData>, LayerOutput<IndicatorSet>, LayerOutput<MomentumLayerData>];
  confluence: ConfluenceResult;
}

/** Everything the engine saw, compact enough to store and hash — reproduces the analysis. */
export interface AnalysisSnapshot {
  engineVersion: string;
  configHash: string;
  nowMs: number;
  instrument: string;
  dataInstrument: string;
  source: string;
  provenance: Provenance;
  timeframes: Record<Timeframe, { bars: number; first: number | null; last: number | null; lastClose: number | null }>;
  tick: { count: number; lastTime: number | null; bid: number | null; ask: number | null };
}

export interface SignalAnalysis {
  id: string;
  snapshotHash: string;
  snapshot: AnalysisSnapshot;
  engineVersion: string;
  instrument: "XAUUSD";
  dataInstrument: string;
  createdAt: number;
  signal: SignalOutcome;
  candidate: Decision["candidate"];
  levels: LevelSet | null;
  evidenceScore: number;
  layerAgreement: { agreeing: number; valid: number; total: 4 };
  dataQualityScore: number;
  regime: MarketRegime;
  validation: ValidationResult;
  decision: Decision;
  analysis: MarketAnalysis;
  provenance: Provenance;
  source: string;
  dataStatus: string;
  explanation: string[];
  /** Always null until an out-of-sample record with enough trades exists. */
  historicalPerformance: null;
}

/** Runs validation → regime → four layers → confluence → session filter. Pure: same input, same output. */
export function analyzeMarket(input: EngineInput, cfg: EngineConfig = DEFAULT_CONFIG): MarketAnalysis {
  const nowMs = input.nowMs;
  const data = buildDataReport(input, cfg);
  const q = data.timeframes;
  const structure = analyzeStructure(q, cfg);
  const regime = detectRegime(q[cfg.regime.timeframe], structure[cfg.regime.timeframe], cfg, nowMs);
  const reference = data.feed.reference;
  const liq: LiquidityLayerData = {
    liquidity1m: analyzeLiquidity(q["1m"], cfg),
    liquidity5m: analyzeLiquidity(q["5m"], cfg),
    priceAction1m: analyzePriceAction(q["1m"], cfg),
    priceAction5m: analyzePriceAction(q["5m"], cfg),
  };
  const indicators = computeIndicators(q, cfg);
  const mom: MomentumLayerData = { momentum: analyzeMomentum(q["1m"], q["5m"], cfg), ticks: analyzeTicks(input.ticks, nowMs, data.feed.tickAgeMs, cfg) };
  const price = reference ?? q["1m"].candles.at(-1)?.close ?? null;
  const layers: MarketAnalysis["layers"] = [
    buildStructureLayer(structure, cfg, nowMs),
    buildLiquidityLayer(liq, price, cfg, nowMs),
    buildIndicatorLayer(indicators, cfg, nowMs),
    buildMomentumLayer(mom, cfg, nowMs),
  ];
  const confluence = computeConfluence(layers, cfg);
  const session = evaluateSessionFilter(nowMs, data, cfg);
  return { computedAt: nowMs, reference, data, structure, regime, indicators, session, layers, confluence };
}

export function buildSnapshot(input: EngineInput, data: DataReport, cfg: EngineConfig): AnalysisSnapshot {
  const timeframes = {} as AnalysisSnapshot["timeframes"];
  for (const tf of TIMEFRAMES) {
    const c = data.timeframes[tf].candles;
    timeframes[tf] = { bars: c.length, first: c[0]?.time ?? null, last: c.at(-1)?.time ?? null, lastClose: c.at(-1)?.close ?? null };
  }
  return {
    engineVersion: ENGINE_VERSION,
    configHash: fnv1a(JSON.stringify(cfg)),
    nowMs: input.nowMs,
    instrument: input.instrument,
    dataInstrument: input.dataInstrument,
    source: input.source,
    provenance: input.provenance,
    timeframes,
    tick: { count: input.ticks.length, lastTime: input.lastTick?.time ?? null, bid: input.lastTick?.bid ?? null, ask: input.lastTick?.ask ?? null },
  };
}

/**
 * Market data → validation → regime → L1–L4 → confluence → decision → levels → independent
 * validation → signal. Returns NO TRADE whenever any rule or check fails.
 */
export function generateSignal(input: EngineInput, cfg: EngineConfig = DEFAULT_CONFIG, previous: PriorSignal[] = []): SignalAnalysis {
  const analysis = analyzeMarket(input, cfg);
  const snapshot = buildSnapshot(input, analysis.data, cfg);
  const snapshotHash = fnv1a(JSON.stringify(snapshot));
  const decision = decideSignal(analysis, cfg);
  const levels = decision.candidate
    ? calculateLevels(
        {
          direction: decision.candidate === "LONG" ? "bullish" : "bearish",
          reference: analysis.reference,
          atr: analysis.indicators.atr5m,
          structure: analysis.structure,
          liquidity: [analyzeLiquidity(analysis.data.timeframes["5m"], cfg), analyzeLiquidity(analysis.data.timeframes["15m"], cfg)],
        },
        cfg,
      )
    : null;
  const validation = validateSignal({ analysis, decision, levels, previous, snapshotHash, cfg });
  const issued = decision.outcome !== "NO TRADE" && validation.status === "VALIDATED";
  const signal: SignalOutcome = issued ? decision.outcome : "NO TRADE";
  const c = analysis.confluence;
  const evidenceScore = decision.candidate === "LONG" ? c.bullishScore : decision.candidate === "SHORT" ? c.bearishScore : Math.max(c.bullishScore, c.bearishScore);
  const fresh = analysis.data.feed.fresh;

  const explanation: string[] = [];
  if (issued) {
    explanation.push(`${signal}: ${c.agreeing} of ${c.validLayers} valid layers ${signal === "LONG" ? "bullish" : "bearish"}, directional evidence ${evidenceScore.toFixed(1)}/100, regime ${analysis.regime.regime.toLowerCase()}.`);
    explanation.push("Levels are analytical reference points, not orders. Targets are not predictions and may not be reached.");
  } else {
    explanation.push(validation.explanation);
    if (decision.candidate) explanation.push(`Evidence leaned ${decision.candidate === "LONG" ? "bullish" : "bearish"} (${evidenceScore.toFixed(1)}/100) but did not meet every rule.`);
  }

  return {
    id: `VX-${input.nowMs.toString(36).toUpperCase()}-${snapshotHash.slice(0, 4).toUpperCase()}`,
    snapshotHash,
    snapshot,
    engineVersion: ENGINE_VERSION,
    instrument: "XAUUSD",
    dataInstrument: input.dataInstrument,
    createdAt: input.nowMs,
    signal,
    candidate: decision.candidate,
    levels: issued ? levels : null,
    evidenceScore,
    layerAgreement: { agreeing: c.agreeing, valid: c.validLayers, total: 4 },
    dataQualityScore: analysis.data.qualityScore,
    regime: analysis.regime,
    validation,
    decision,
    analysis,
    provenance: input.provenance,
    source: input.source,
    dataStatus: `${input.provenance}${fresh ? " · fresh" : " · stale"}${analysis.data.warnings.length ? ` · ${analysis.data.warnings.length} warning${analysis.data.warnings.length > 1 ? "s" : ""}` : ""}`,
    explanation,
    historicalPerformance: null,
  };
}

export const toPrior = (s: SignalAnalysis): PriorSignal => ({ id: s.id, signal: s.signal, createdAt: s.createdAt, snapshotHash: s.snapshotHash, reference: s.analysis.reference });
