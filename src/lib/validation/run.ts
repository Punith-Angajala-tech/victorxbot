import type { EngineConfig } from "../engine/config";
import { DEFAULT_CONFIG } from "../engine/config";
import type { SignalAnalysis } from "../engine/SignalGenerationOrchestrator";
import { TF_SECONDS, TIMEFRAMES, type EngineInput, type Timeframe } from "../engine/types";
import type { EventRisk } from "../intel/EventRiskService";
import type { ResearchEvidence } from "../quant/integration";
import type { Candle } from "../market/types";
import { auditCandleSeries, validateCandleAggregation } from "./market-integrity";
import { REFERENCE_CALCULATION_VERSION, VALIDATION_RULES, VALIDATION_RULES_VERSION } from "./rules";
import { adxReference, atrReference, bollingerReference, comparisonValues, emaReference, hashValidationInput, macdReference, realizedVolatilityReference, rsiReference, rsiStateReference, vwapReference } from "./reference";
import { assessSampleAdequacy } from "./statistics";
import { auditConfluence } from "./score-audit";
import type { CheckStatus, NumericalComparison, SignalQualityStatus, ValidationCheck, ValidationReport, ValidationStatus } from "./types";

function last(values: readonly (number | null)[]): number | null {
  return values.length ? values[values.length - 1] ?? null : null;
}

function valueOf(components: Record<string, number | null> | undefined, name: string): number | null {
  const value = components?.[name];
  return value === undefined ? null : value;
}

function makeComparison(id: string, label: string, timeframe: string, primary: number | null, reference: number | null, convention: string): NumericalComparison {
  const { absoluteError, relativeError } = comparisonValues(primary, reference, VALIDATION_RULES.numerical.epsilon);
  const referenceMagnitude = reference !== null && Number.isFinite(reference) ? Math.abs(reference) : 0;
  const tolerance = Math.max(VALIDATION_RULES.numerical.absoluteTolerance, VALIDATION_RULES.numerical.relativeTolerance * Math.max(referenceMagnitude, VALIDATION_RULES.numerical.epsilon));
  const comparable = absoluteError !== null && relativeError !== null;
  const status = !comparable ? "UNAVAILABLE" : absoluteError <= VALIDATION_RULES.numerical.absoluteTolerance || relativeError <= VALIDATION_RULES.numerical.relativeTolerance ? "PASS" : "FAIL";
  return { id, label, timeframe, primary, reference, absoluteError, relativeError, tolerance, convention, status };
}

function verifyIndicators(signal: SignalAnalysis, config: EngineConfig): NumericalComparison[] {
  const comparisons: NumericalComparison[] = [];
  const analysis = signal.analysis;
  for (const timeframe of TIMEFRAMES) {
    const candles = analysis.data.timeframes[timeframe].candles;
    const closes = candles.map((candle) => candle.close);
    for (const reading of analysis.indicators.byTimeframe[timeframe]) {
      const components = reading.components;
      if (reading.id.includes("-ema-")) {
        for (const key of Object.keys(components ?? {}).filter((name) => name.startsWith("EMA"))) {
          const period = Number(key.slice(3));
          const reference = Number.isInteger(period) ? last(emaReference(closes, period)) : null;
          comparisons.push(makeComparison(`${reading.id}-${key}`, `${key} · SMA-seeded sequential EMA`, timeframe, valueOf(components, key), reference, "EMA α = 2/(period+1), seeded from the first-period SMA"));
        }
      }
      if (reading.id.includes("-rsi")) {
        const period = Number(reading.id.match(/rsi(\d+)$/)?.[1]);
        const rsiValue = Number.isInteger(period) ? last(rsiReference(closes, period)) : null;
        const state = Number.isInteger(period) ? rsiStateReference(closes, period) : { averageGain: null, averageLoss: null };
        comparisons.push(makeComparison(`${reading.id}-value`, `RSI ${period}`, timeframe, valueOf(components, "RSI"), rsiValue, "Wilder smoothing; initial mean gain/loss; no-movement case = 50"));
        comparisons.push(makeComparison(`${reading.id}-gain`, `RSI ${period} average gain`, timeframe, valueOf(components, "averageGain"), state.averageGain, "Wilder average of positive close changes"));
        comparisons.push(makeComparison(`${reading.id}-loss`, `RSI ${period} average loss`, timeframe, valueOf(components, "averageLoss"), state.averageLoss, "Wilder average of negative close changes as positive magnitudes"));
      }
      if (reading.id === "5m-atr14") {
        comparisons.push(makeComparison("atr-5m-14", "ATR 14", timeframe, valueOf(components, "ATR14"), last(atrReference(candles, 14)), "True range includes prior-close gaps; SMA seed then Wilder recurrence"));
      }
      if (reading.id === "15m-adx14") {
        const reference = adxReference(candles, 14);
        comparisons.push(makeComparison("adx-15m-14", "ADX 14", timeframe, valueOf(components, "ADX"), last(reference.adx), "Directional movement with Wilder smoothed TR/+DM/−DM and ADX"));
        comparisons.push(makeComparison("plus-di-15m-14", "+DI 14", timeframe, valueOf(components, "plusDI"), last(reference.plusDI), "Wilder-smoothed positive directional movement / true range"));
        comparisons.push(makeComparison("minus-di-15m-14", "−DI 14", timeframe, valueOf(components, "minusDI"), last(reference.minusDI), "Wilder-smoothed negative directional movement / true range"));
      }
      if (reading.id === "5m-bb") {
        const reference = bollingerReference(closes, 20, 2);
        for (const key of ["middle", "upper", "lower", "standardDeviation", "percentB", "bandwidth"] as const) {
          comparisons.push(makeComparison(`bollinger-5m-${key}`, `Bollinger ${key}`, timeframe, valueOf(components, key), last(reference[key]), "20-bar SMA ± 2 population standard deviations"));
        }
      }
      if (reading.id === "15m-macd") {
        const reference = macdReference(closes);
        comparisons.push(makeComparison("macd-15m-line", "MACD line", timeframe, valueOf(components, "MACD"), last(reference.line), "SMA-seeded EMA(12) − EMA(26)"));
        comparisons.push(makeComparison("macd-15m-signal", "MACD signal", timeframe, valueOf(components, "signal"), last(reference.signal), "SMA-seeded EMA(9) of MACD line"));
        comparisons.push(makeComparison("macd-15m-histogram", "MACD histogram", timeframe, valueOf(components, "histogram"), last(reference.histogram), "MACD line − signal line"));
      }
    }
  }
  const vwap = analysis.indicators.vwap;
  const vwapBars = vwap.timeframe ? analysis.data.timeframes[vwap.timeframe].candles : [];
  const vwapReferenceValue = vwap.anchor === null ? null : last(vwapReference(vwapBars, vwap.anchor));
  comparisons.push(makeComparison("daily-vwap", "Daily VWAP", vwap.timeframe ?? "1m", vwap.value, vwapReferenceValue, "Typical price × provider volume; cumulative from 00:00 UTC anchor"));

  const momentum = analysis.layers[3].data.momentum;
  const oneMinute = analysis.data.timeframes["1m"].candles;
  const oneMinuteCloses = oneMinute.map((candle) => candle.close);
  const n = config.momentum.rocBars;
  const currentClose = oneMinuteCloses[oneMinuteCloses.length - 1];
  const priorClose = oneMinuteCloses[oneMinuteCloses.length - n - 1];
  const referenceRoc = currentClose === undefined || priorClose === undefined ? null : currentClose - priorClose;
  const priorPriorClose = oneMinuteCloses[oneMinuteCloses.length - (2 * n) - 1];
  const priorRoc = priorClose === undefined || priorPriorClose === undefined ? null : priorClose - priorPriorClose;
  const referenceAcceleration = referenceRoc === null || priorRoc === null ? null : referenceRoc - priorRoc;
  const referenceAtr = last(atrReference(oneMinute, 14));
  const adjustedMove = referenceRoc === null || referenceAtr === null || referenceAtr === 0 ? null : referenceRoc / referenceAtr;
  comparisons.push(makeComparison("momentum-roc-1m", "1m close-to-close momentum", "1m", momentum.roc, referenceRoc, `${n}-bar close difference; not a percentage return`));
  comparisons.push(makeComparison("momentum-acceleration-1m", "Momentum acceleration", "1m", momentum.acceleration, referenceAcceleration, "Current n-bar close difference minus the preceding n-bar difference"));
  comparisons.push(makeComparison("momentum-atr-adjusted-1m", "ATR-adjusted move", "1m", momentum.volAdjustedMove, adjustedMove, "n-bar close difference divided by independently computed ATR(14)"));
  const realized = realizedVolatilityReference(oneMinuteCloses.slice(-101));
  comparisons.push(makeComparison("realized-volatility-1m", "Realized volatility · primary unavailable", "1m", null, realized, "Square root of summed squared log returns; no matching primary output is exposed"));
  return comparisons;
}

function check(id: string, label: string, status: CheckStatus, detail: string, critical: boolean): ValidationCheck {
  return { id, label, status, detail, critical };
}

function istTimestamp(epochMs: number): string {
  return `${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium", hour12: false }).format(new Date(epochMs))} IST`;
}

function fingerprint(input: EngineInput, config: EngineConfig): string {
  const fullInputs = {
    instrument: input.instrument,
    dataInstrument: input.dataInstrument,
    nowMs: input.nowMs,
    source: input.source,
    provenance: input.provenance,
    feedConnected: input.feedConnected,
    lastTick: input.lastTick,
    lastTickAt: input.lastTickAt,
    timeframes: TIMEFRAMES.map((timeframe) => ({
      timeframe,
      source: input.timeframes[timeframe].source,
      provenance: input.timeframes[timeframe].provenance,
      fetchedAt: input.timeframes[timeframe].fetchedAt,
      error: input.timeframes[timeframe].error,
      aggregated: input.timeframes[timeframe].aggregated ?? false,
      candles: input.timeframes[timeframe].candles,
    })),
    ticks: input.ticks,
    config,
  };
  return hashValidationInput(JSON.stringify(fullInputs));
}

export function createValidationReport(input: {
  engineInput: EngineInput;
  signal: SignalAnalysis;
  eventRisk?: EventRisk | null;
  researchEvidence?: ResearchEvidence | null;
  config?: EngineConfig;
  observedOutcomeCounts?: { successes: number; observations: number } | null;
  supersedesValidationId?: string | null;
}): ValidationReport {
  const config = input.config ?? DEFAULT_CONFIG;
  const { engineInput, signal } = input;
  const analyses = signal.analysis;
  const sourceFingerprint = fingerprint(engineInput, config);
  const datasetId = `VX-DATA-${sourceFingerprint}`;
  const timeframeIntegrity = TIMEFRAMES.map((timeframe) => auditCandleSeries({
    candles: engineInput.timeframes[timeframe].candles,
    timeframe,
    source: engineInput.timeframes[timeframe].source,
    provenance: engineInput.timeframes[timeframe].provenance,
    intervalSec: TF_SECONDS[timeframe],
    marketTradesContinuously: engineInput.provenance === "simulated" || engineInput.dataInstrument !== "XAUUSD",
  }));
  const aggregations = TIMEFRAMES.filter((timeframe) => timeframe !== "1m" && engineInput.timeframes[timeframe].aggregated).map((timeframe) => validateCandleAggregation({
    source: engineInput.timeframes["1m"].candles,
    aggregated: engineInput.timeframes[timeframe].candles,
    timeframe,
    intervalSec: TF_SECONDS[timeframe],
    absoluteTolerance: VALIDATION_RULES.numerical.absoluteTolerance,
    relativeTolerance: VALIDATION_RULES.numerical.relativeTolerance,
  }));
  const comparisons = verifyIndicators(signal, config);
  const scoreAudit = auditConfluence(analyses.layers, analyses.confluence, config);
  const outcomes = input.observedOutcomeCounts ?? null;
  const sampleAdequacy = assessSampleAdequacy({
    successes: outcomes?.successes ?? null,
    observations: outcomes?.observations ?? 0,
    minimumObservations: VALIDATION_RULES.statistics.minimumAdequateSample,
    maximumIntervalWidth: VALIDATION_RULES.statistics.maximumIntervalWidth,
    confidenceLevel: VALIDATION_RULES.statistics.confidenceLevel,
  });
  const hardDataFailure = timeframeIntegrity.some((row) => row.status === "FAIL") || aggregations.some((row) => row.status === "FAIL");
  const requiredTimeframesReady = config.requiredTimeframes.every((timeframe) => analyses.data.timeframes[timeframe].sufficient);
  const failedComparisons = comparisons.filter((row) => row.status === "FAIL");
  const unavailableComparisons = comparisons.filter((row) => row.status === "UNAVAILABLE");
  const requiredUnavailableComparisons = unavailableComparisons.filter((row) => row.id !== "realized-volatility-1m");
  const mathStatus: CheckStatus = failedComparisons.length ? "FAIL" : unavailableComparisons.length ? (comparisons.some((row) => row.status === "PASS") ? "WARNING" : "UNAVAILABLE") : "PASS";
  const dataStatus: CheckStatus = hardDataFailure ? "FAIL" : !requiredTimeframesReady ? "WARNING" : timeframeIntegrity.some((row) => row.status === "WARNING") ? "WARNING" : "PASS";
  const feedFreshness: CheckStatus = analyses.data.feed.fresh && analyses.data.feed.connected && analyses.data.feed.spreadValid ? "PASS" : "WARNING";
  const eventLevel = input.eventRisk?.level ?? "UNKNOWN";
  const model = input.researchEvidence ?? null;
  const calibration: ValidationReport["calibration"] = {
    status: model?.status === "provided" ? "UNAVAILABLE" : "NOT_APPLICABLE",
    modelId: model?.modelId ?? null,
    modelVersion: model?.version ?? null,
    calibrationVersion: null,
    sampleSize: null,
    brierScore: null,
    logLoss: null,
    expectedCalibrationError: null,
    reason: model?.status === "provided"
      ? "A classifier output exists, but no separate chronological calibration-fit and evaluation artifact is available. It is not a signal-success probability."
      : "No contributing probabilistic model; calibration is not applicable.",
  };
  const checks: ValidationCheck[] = [
    check("data-integrity", "Raw market data integrity", dataStatus, `${timeframeIntegrity.reduce((sum, row) => sum + row.received, 0)} provider bars inspected; ${timeframeIntegrity.reduce((sum, row) => sum + row.invalid, 0)} invalid, ${timeframeIntegrity.reduce((sum, row) => sum + row.duplicates, 0)} duplicate, ${timeframeIntegrity.reduce((sum, row) => sum + row.outOfOrder, 0)} out-of-order`, true),
    check("data-freshness", "Feed freshness and quote integrity", feedFreshness, `Connected: ${analyses.data.feed.connected ? "yes" : "no"}; fresh tick: ${analyses.data.feed.fresh ? "yes" : "no"}; valid spread: ${analyses.data.feed.spreadValid ? "yes" : "no"}`, true),
    check("mathematics", "Independent indicator verification", mathStatus, `${comparisons.filter((row) => row.status === "PASS").length} comparisons passed, ${failedComparisons.length} failed, ${unavailableComparisons.length} unavailable`, true),
    check("score-audit", "Confluence score audit", scoreAudit.status, scoreAudit.issues.length ? scoreAudit.issues.join("; ") : scoreAudit.duplicateEvidence.length ? scoreAudit.duplicateEvidence.join("; ") : scoreAudit.contradictions.length ? scoreAudit.contradictions.join("; ") : "Independent weights, normalization, contributions and score range agree", true),
    check("statistical-evidence", "Observed outcome evidence", sampleAdequacy.status === "ADEQUATE" ? "PASS" : "UNAVAILABLE", sampleAdequacy.rationale, true),
    check("model-integrity", "Research model integrity", model?.status === "provided" ? "PASS" : model?.status === "rejected" ? "WARNING" : "PASS", model?.status === "provided" ? `Validated registry entry ${model.modelId} v${model.version} supplied supplementary evidence only` : model?.reason ?? "No research model contributed to this report", false),
    check("probability-calibration", "Probability calibration", calibration.status === "CALIBRATED" ? "PASS" : "UNAVAILABLE", calibration.reason, false),
    check("event-risk", "Economic event-risk context", input.eventRisk ? eventLevel === "UNKNOWN" ? "WARNING" : "PASS" : "UNAVAILABLE", input.eventRisk?.reasons.join(" ") ?? "Event-risk data was not available at validation time; status remains unknown", false),
    check("reproducibility", "Input identity and replay", "WARNING", `Full input fingerprint ${sourceFingerprint} recorded; raw bars are not retained, so exact replay requires the original provider dataset.`, false),
  ];
  const reasons: string[] = [];
  const warnings: string[] = [];
  if (hardDataFailure) reasons.push("Raw input or aggregation integrity failed; analytical approval is blocked.");
  if (failedComparisons.length) reasons.push(`${failedComparisons.length} mathematical comparison${failedComparisons.length === 1 ? "" : "s"} exceeded tolerance.`);
  if (scoreAudit.status === "FAIL") reasons.push("The confluence score did not pass its independent audit.");
  if (!requiredTimeframesReady) reasons.push(`Required timeframes lack sufficient completed bars: ${config.requiredTimeframes.filter((timeframe) => !analyses.data.timeframes[timeframe].sufficient).join(", " )}.`);
  if (feedFreshness !== "PASS") reasons.push("Price feed freshness, connection or spread integrity is not currently verified.");
  if (sampleAdequacy.status !== "ADEQUATE") reasons.push(sampleAdequacy.rationale);
  if (unavailableComparisons.length) warnings.push(`${unavailableComparisons.length} comparison(s) were unavailable, including calculations without a primary value or sufficient warm-up.`);
  if (engineInput.provenance === "simulated" || engineInput.provenance === "sample") warnings.push(`${engineInput.provenance} provenance: this report does not describe observed live-market performance.`);
  if (engineInput.dataInstrument.includes("PAXG")) warnings.push("PAXG/USDT is a gold-backed token proxy, not spot XAUUSD.");
  if (eventLevel === "UNKNOWN") warnings.push("Economic event-risk state is unknown; no normal-risk assumption was made.");
  if (model?.status === "provided") warnings.push("Research probability output is supplementary and uncalibrated; no success probability is reported.");

  const rejected = hardDataFailure || failedComparisons.length > 0 || scoreAudit.status === "FAIL";
  const evidenceInsufficient = !requiredTimeframesReady || feedFreshness !== "PASS" || sampleAdequacy.status !== "ADEQUATE" || requiredUnavailableComparisons.length > 0;
  const conditional = timeframeIntegrity.some((row) => row.status === "WARNING") || eventLevel === "UNKNOWN" || (model?.status === "provided" && calibration.status !== "CALIBRATED");
  const status: ValidationStatus = rejected ? "REJECTED" : evidenceInsufficient ? "INSUFFICIENT_EVIDENCE" : conditional ? "CONDITIONALLY_VALIDATED" : "VALIDATED";
  const qualityStatus: SignalQualityStatus = rejected ? "REJECTED" : evidenceInsufficient ? "INSUFFICIENT_EVIDENCE" : conditional ? "CONDITIONALLY_APPROVED" : "APPROVED_FOR_ANALYTICAL_DISPLAY";
  if (!reasons.length && status !== "VALIDATED") reasons.push(status === "CONDITIONALLY_VALIDATED" ? "Required checks passed with disclosed non-critical limitations." : "No critical defect was detected, but available evidence is insufficient for full validation.");
  const createdAtUtc = new Date(engineInput.nowMs).toISOString();
  const reportCore = {
    createdAtUtc,
    datasetId,
    sourceFingerprint,
    signalId: signal.id,
    supersedesValidationId: input.supersedesValidationId ?? null,
    status,
    qualityStatus,
    comparisons,
    timeframeIntegrity,
    scoreAudit,
    checks,
    ruleSetVersion: VALIDATION_RULES_VERSION,
    referenceVersion: REFERENCE_CALCULATION_VERSION,
  };
  const reportHash = hashValidationInput(JSON.stringify(reportCore));
  return {
    validationId: `VX-VAL-${engineInput.nowMs.toString(36).toUpperCase()}-${reportHash.toUpperCase()}`,
    reportHash,
    supersedesValidationId: input.supersedesValidationId ?? null,
    createdAtUtc,
    createdAtIst: istTimestamp(engineInput.nowMs),
    instrument: signal.instrument,
    dataInstrument: signal.dataInstrument,
    timeframe: "multi-timeframe",
    datasetId,
    inputFingerprint: sourceFingerprint,
    source: engineInput.source,
    provenance: engineInput.provenance,
    signalId: signal.id,
    signalOutcome: signal.signal,
    candidate: signal.candidate,
    analyticalScore: signal.evidenceScore,
    historicalOutcomeCount: sampleAdequacy.observations,
    engineVersion: signal.engineVersion,
    referenceVersion: REFERENCE_CALCULATION_VERSION,
    ruleSetVersion: VALIDATION_RULES_VERSION,
    checks,
    comparisons,
    timeframeIntegrity,
    aggregations,
    scoreAudit,
    sampleAdequacy,
    calibration,
    eventRisk: input.eventRisk ? { level: input.eventRisk.level, reasons: [...input.eventRisk.reasons] } : null,
    qualityStatus,
    status,
    reasons,
    warnings,
    rawInputsRetained: false,
  };
}