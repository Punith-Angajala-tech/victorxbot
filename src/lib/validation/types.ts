import type { Provenance } from "../market/types";

export type ValidationStatus = "VALIDATED" | "CONDITIONALLY_VALIDATED" | "INSUFFICIENT_EVIDENCE" | "REJECTED" | "VALIDATION_ERROR";
export type SignalQualityStatus = "APPROVED_FOR_ANALYTICAL_DISPLAY" | "CONDITIONALLY_APPROVED" | "INSUFFICIENT_EVIDENCE" | "REJECTED";
export type CheckStatus = "PASS" | "WARNING" | "FAIL" | "UNAVAILABLE";
export type ComparisonStatus = "PASS" | "FAIL" | "UNAVAILABLE";

export interface ValidationCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  critical: boolean;
}

export interface NumericalComparison {
  id: string;
  label: string;
  timeframe: string;
  primary: number | null;
  reference: number | null;
  absoluteError: number | null;
  relativeError: number | null;
  tolerance: number;
  convention: string;
  status: ComparisonStatus;
}

export interface TimeframeIntegrity {
  timeframe: string;
  source: string;
  provenance: Provenance;
  received: number;
  invalid: number;
  duplicates: number;
  outOfOrder: number;
  missing: number | null;
  issues: string[];
  status: CheckStatus;
}

export interface AggregationAudit {
  timeframe: string;
  compared: number;
  mismatches: number;
  status: CheckStatus;
  detail: string;
}

export interface ScoreContributionAudit {
  layerId: number;
  layerName: string;
  configuredWeight: number;
  normalizedWeight: number;
  bullishContribution: number;
  bearishContribution: number;
  valid: boolean;
}

export interface ScoreAudit {
  status: CheckStatus;
  expectedBullish: number;
  expectedBearish: number;
  actualBullish: number;
  actualBearish: number;
  expectedNet: number;
  actualNet: number;
  contributions: ScoreContributionAudit[];
  duplicateEvidence: string[];
  contradictions: string[];
  issues: string[];
}

export interface SampleAdequacy {
  observations: number;
  qualifyingOutcomes: number | null;
  estimate: number | null;
  confidenceLevel: number;
  interval: [number, number] | null;
  intervalWidth: number | null;
  adequate: boolean;
  status: "ADEQUATE" | "INSUFFICIENT" | "UNAVAILABLE";
  rationale: string;
}

export interface CalibrationSummary {
  status: "CALIBRATED" | "UNAVAILABLE" | "NOT_APPLICABLE";
  modelId: string | null;
  modelVersion: number | null;
  calibrationVersion: string | null;
  sampleSize: number | null;
  brierScore: number | null;
  logLoss: number | null;
  expectedCalibrationError: number | null;
  reason: string;
}

export interface ValidationReport {
  validationId: string;
  reportHash: string;
  /** Non-null only for a new immutable report that explicitly supersedes an earlier one. */
  supersedesValidationId: string | null;
  createdAtUtc: string;
  createdAtIst: string;
  instrument: string;
  dataInstrument: string;
  timeframe: "multi-timeframe";
  datasetId: string;
  inputFingerprint: string;
  source: string;
  provenance: Provenance;
  signalId: string;
  signalOutcome: "LONG" | "SHORT" | "NO TRADE";
  candidate: "LONG" | "SHORT" | null;
  analyticalScore: number;
  historicalOutcomeCount: number;
  engineVersion: string;
  referenceVersion: string;
  ruleSetVersion: string;
  checks: ValidationCheck[];
  comparisons: NumericalComparison[];
  timeframeIntegrity: TimeframeIntegrity[];
  aggregations: AggregationAudit[];
  scoreAudit: ScoreAudit;
  sampleAdequacy: SampleAdequacy;
  calibration: CalibrationSummary;
  eventRisk: { level: string; reasons: string[] } | null;
  qualityStatus: SignalQualityStatus;
  status: ValidationStatus;
  reasons: string[];
  warnings: string[];
  rawInputsRetained: false;
}