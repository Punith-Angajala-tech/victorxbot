import type { Provenance } from "../../market/types";
import type { SetupFamily } from "./config";
import type { Side, Timeframe } from "../types";

export type ScalperDirection = "BUY" | "SELL";
export const toDirection = (s: Side): ScalperDirection => (s === "bullish" ? "BUY" : "SELL");

export interface SetupCandidate {
  candidateId: string;
  family: SetupFamily;
  side: Side;
  detectedAt: number;
  /** Open times (UTC s) of the candles the setup was derived from. */
  sourceCandles: number[];
  supporting: string[];
  conflicting: string[];
  /** Age in completed 5m bars since the defining event. */
  ageBars: number;
  entryCondition: string;
  invalidationCondition: string;
  /** Structural anchor of the entry (retest level, zone edge, FVG edge...). */
  entryAnchor: { price: number; source: string; timeframe: Timeframe };
  /** The price whose violation logically invalidates the setup. */
  structuralInvalidation: { price: number; source: string; timeframe: Timeframe } | null;
  dataQuality: number;
  configVersion: string;
}

export interface EntryCalc {
  valid: boolean;
  reason: string | null;
  reference: number;
  quoteSide: "ask" | "bid";
  quotePrice: number;
  zoneLow: number;
  zoneHigh: number;
  preferred: number;
  maxDeviation: number;
  deviation: number;
  confirmation: string;
  invalidation: string;
  derivation: string;
}

export interface StopCalc {
  valid: boolean;
  reason: string | null;
  price: number | null;
  structuralSource: string | null;
  bufferMethod: string;
  atr: number;
  timeframe: Timeframe | null;
  riskDistance: number | null;
  computedAt: number;
}

export interface TargetCalc {
  price: number;
  basis: string;
  kind: "structural" | "projected";
  distance: number;
  rewardRisk: number;
  netRewardRisk: number;
  valid: boolean;
}

export interface TargetSet {
  valid: boolean;
  reason: string | null;
  tp1: TargetCalc | null;
  tp2: TargetCalc | null;
}

export interface CostCalc {
  spread: number | null;
  spreadAtrRatio: number | null;
  slippage: number;
  roundTripCost: number;
  netRewardRiskTp1: number | null;
  valid: boolean;
  reason: string | null;
  convention: string;
}

export interface GateCheck {
  id: string;
  label: string;
  pass: boolean;
  critical: boolean;
  detail: string;
}

export interface QualityAssessment {
  pass: boolean;
  /** Analytical quality score 0–100 — NOT a probability of winning. */
  score: number;
  components: Record<string, number>;
  checks: GateCheck[];
  failures: string[];
}

export interface EvaluatedCandidate {
  setup: SetupCandidate;
  entry: EntryCalc | null;
  stop: StopCalc | null;
  targets: TargetSet | null;
  cost: CostCalc | null;
  quality: QualityAssessment | null;
  rejectedReason: string | null;
}

export interface TimeframeView {
  timeframe: Timeframe;
  role: string;
  bias: "bullish" | "bearish" | "neutral" | "missing";
  detail: string;
}

export interface AlignmentReport {
  views: TimeframeView[];
  bullish: Timeframe[];
  bearish: Timeframe[];
  neutral: Timeframe[];
  missing: Timeframe[];
  conflicting: Timeframe[];
  /** Net agreement −1 (all bearish) … 1 (all bullish) over available timeframes. */
  agreement: number;
}

export interface ScalperSignal {
  id: string;
  mode: "SCALPER";
  strategyVersion: string;
  candidateId: string;
  direction: ScalperDirection;
  family: SetupFamily;
  researchInstrument: "XAUUSD";
  dataInstrument: string;
  isProxy: boolean;
  provenance: Provenance;
  source: string;
  snapshotHash: string;
  reference: number;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  entry: EntryCalc;
  stop: StopCalc;
  targets: { tp1: TargetCalc; tp2: TargetCalc };
  cost: CostCalc;
  quality: QualityAssessment;
  alignment: AlignmentReport;
  layers: { name: string; direction: string; summary: string }[];
  setup: SetupCandidate;
  dataTimestamp: number;
  createdAt: number;
  expiresAt: number;
  analysisDurationMs: number;
}

export type ScalperStageId =
  | "init" | "market-data" | "conditions" | "mtf" | "layer1" | "layer2" | "layer3" | "layer4"
  | "setups" | "levels" | "cost" | "quant" | "math" | "gate" | "final";

export interface ScalperStage {
  id: ScalperStageId;
  label: string;
  status: "completed" | "warning" | "failed" | "skipped";
  summary: string;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  scan: number;
}
