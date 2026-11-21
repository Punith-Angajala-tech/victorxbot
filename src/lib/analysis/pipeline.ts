import { aggregateCandles } from "../market/candles";
import { INSTRUMENT, round2, type Candle, type Provenance, type Tick } from "../market/types";
import { dataFreshness, detectGaps, validateCandles, type Freshness } from "../market/validation";
import {
  runConfluence,
  runLiquidityAnalysis,
  runRegimeFilter,
  runTickVelocity,
  type ConfluenceData,
  type LiquidityData,
  type RegimeData,
  type VelocityData,
} from "./algorithms";
import type { Bias, LayerResult } from "./types";

export const ANALYSIS_TTL_MS = 15 * 60 * 1000;
export const MAX_DATA_AGE_MS = 5_000;

export interface AnalysisInput {
  candles1m: Candle[];
  ticks: Tick[];
  spread: number;
  nowMs: number;
  lastUpdateMs: number | null;
  provenance: Provenance;
  source: string;
}

export interface Layers {
  A: LayerResult<RegimeData>;
  B: LayerResult<LiquidityData>;
  C: LayerResult<ConfluenceData>;
  D: LayerResult<VelocityData>;
}

export interface PipelineStage {
  name: string;
  ok: boolean;
  detail: string;
}

export interface AnalysisResult {
  id: string;
  instrument: typeof INSTRUMENT;
  createdAt: number;
  expiresAt: number;
  direction: Bias;
  classification: string;
  referencePrice: number | null;
  tp1: number | null;
  tp2: number | null;
  riskLevel: number | null;
  atr: number | null;
  confirmations: string[];
  layers: Layers;
  stages: PipelineStage[];
  agreeing: number;
  /** Count of aligned layers × 25. Illustrative only — not a probability. */
  illustrativeScore: number;
  provenance: Provenance;
  source: string;
  freshness: Freshness;
  dataAgeMs: number | null;
}

/** Runs all four layers on the current data. Used live and by `runAnalysis`. */
export function computeLayers(input: Pick<AnalysisInput, "candles1m" | "ticks" | "spread" | "nowMs">): Layers {
  const candles5m = aggregateCandles(input.candles1m, 300);
  return {
    A: runRegimeFilter({ candles: input.candles1m, spread: input.spread, nowMs: input.nowMs }),
    B: runLiquidityAnalysis({ candles: input.candles1m }),
    C: runConfluence({ candles1m: input.candles1m, candles5m, nowMs: input.nowMs }),
    D: runTickVelocity({ ticks: input.ticks, candles: input.candles1m, nowMs: input.nowMs }),
  };
}

export function decideDirection(layers: Layers, dataValid: boolean): { direction: Bias; agreeing: number } {
  const votes = [layers.B.bias, layers.C.bias, layers.D.bias];
  const bull = votes.filter((b) => b === "bullish").length;
  const bear = votes.filter((b) => b === "bearish").length;
  if (!dataValid || !layers.A.pass) return { direction: "neutral", agreeing: 0 };
  if (bull >= 2 && bear === 0) return { direction: "bullish", agreeing: bull };
  if (bear >= 2 && bull === 0) return { direction: "bearish", agreeing: bear };
  return { direction: "neutral", agreeing: 0 };
}

/**
 * Market data → validation → regime → strategy layers → calculations → independent validation → result.
 * Produces research scenarios, never executable orders.
 */
export function runAnalysis(input: AnalysisInput): AnalysisResult {
  const { candles1m, nowMs, lastUpdateMs, provenance, source } = input;
  const issues = validateCandles(candles1m);
  const gaps = detectGaps(candles1m, 60);
  const freshness = dataFreshness(lastUpdateMs, nowMs, MAX_DATA_AGE_MS);
  const enoughBars = candles1m.length >= 260;
  const dataValid = issues.length === 0 && freshness === "fresh" && enoughBars;

  const layers = computeLayers(input);
  const { direction, agreeing } = decideDirection(layers, dataValid);

  const ref = candles1m.at(-1)?.close ?? null;
  const atr = layers.A.data.atr14;
  const sign = direction === "bullish" ? 1 : direction === "bearish" ? -1 : 0;
  const levels =
    sign !== 0 && ref !== null && atr !== null
      ? { tp1: round2(ref + sign * atr), tp2: round2(ref + sign * 2 * atr), risk: round2(ref - sign * 1.5 * atr) }
      : { tp1: null, tp2: null, risk: null };

  const all = [layers.A, layers.B, layers.C, layers.D];
  const confirmations = all.filter((l) => l.pass && (l.id === "A" || l.bias === direction)).map((l) => `${l.id} · ${l.summary}`);
  const illustrativeScore = direction === "neutral" ? 0 : 25 * (1 + agreeing);

  const stages: PipelineStage[] = [
    { name: "Market data", ok: candles1m.length > 0, detail: `${candles1m.length} × 1m bars · ${PROV_NAME[provenance]}` },
    {
      name: "Data validation",
      ok: dataValid,
      detail: !enoughBars
        ? "Not enough history"
        : issues.length
          ? `${issues.length} candle issues`
          : freshness !== "fresh"
            ? `Feed ${freshness}`
            : `Clean · ${gaps.length} gaps`,
    },
    { name: "Regime detection", ok: layers.A.pass, detail: layers.A.summary },
    {
      name: "Strategy analysis",
      ok: [layers.B, layers.C, layers.D].some((l) => l.pass),
      detail: `B ${layers.B.bias} · C ${layers.C.bias} · D ${layers.D.bias}`,
    },
    { name: "Calculations", ok: atr !== null, detail: atr === null ? "ATR unavailable" : `ATR(14) ${atr.toFixed(2)}` },
    {
      name: "Independent validation",
      ok: direction !== "neutral",
      detail: direction === "neutral" ? "No 2-of-3 consensus with regime pass" : `${agreeing}/3 layers agree`,
    },
  ];

  return {
    id: `VX-${nowMs.toString(36).toUpperCase().slice(-6)}`,
    instrument: INSTRUMENT,
    createdAt: nowMs,
    expiresAt: nowMs + ANALYSIS_TTL_MS,
    direction,
    classification:
      direction === "bullish"
        ? "Bullish research scenario"
        : direction === "bearish"
          ? "Bearish research scenario"
          : "No directional consensus",
    referencePrice: ref,
    tp1: levels.tp1,
    tp2: levels.tp2,
    riskLevel: levels.risk,
    atr,
    confirmations,
    layers,
    stages,
    agreeing,
    illustrativeScore,
    provenance,
    source,
    freshness,
    dataAgeMs: lastUpdateMs === null ? null : nowMs - lastUpdateMs,
  };
}

const PROV_NAME: Record<Provenance, string> = {
  simulated: "simulated",
  sample: "sample",
  historical: "historical",
  live: "live",
};
