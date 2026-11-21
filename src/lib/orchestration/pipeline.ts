import { DEFAULT_CONFIG, ENGINE_VERSION, type EngineConfig } from "@/lib/engine/config";
import { buildDataReport } from "@/lib/engine/DataValidationService";
import { generateSignal, type SignalAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import type { PriorSignal } from "@/lib/engine/SignalValidationEngine";
import type { EngineInput, Timeframe } from "@/lib/engine/types";
import type { EventRisk } from "@/lib/intel/EventRiskService";
import type { ResearchEvidence } from "@/lib/quant/integration";
import { createValidationReport } from "@/lib/validation/run";
import type { ValidationReport } from "@/lib/validation/types";
import { buildSignalDedupeKey } from "./deduplication";
import type { PipelineStageId, PipelineStageResult, PipelineRunStatus, SignalLifecycleStatus } from "./types";

export interface SignalPipelineInput {
  engineInput: EngineInput;
  sessionKey: string;
  previous: PriorSignal[];
  eventRisk: EventRisk | null;
  researchEvidence: ResearchEvidence | null;
  config?: EngineConfig;
  now?: () => number;
}

export interface SignalPipelineResult {
  status: PipelineRunStatus;
  stages: PipelineStageResult[];
  failureReasons: string[];
  retryEligible: boolean;
  signal: SignalAnalysis | null;
  validationReport: ValidationReport | null;
  recommendedStatus: SignalLifecycleStatus | null;
  dedupeKey: string | null;
  dataQuality: number | null;
}

const STAGE_LABELS: Record<PipelineStageId, string> = {
  "market-data-quality": "Market data quality",
  "market-regime": "Market regime",
  "economic-event-risk": "Economic event risk",
  "four-layer-analysis": "Four-layer analysis",
  "research-evidence": "Validated research evidence",
  "candidate-generation": "Candidate generation",
  "independent-validation": "Independent validation",
  "signal-quality-assurance": "Signal quality assurance",
  "signal-decision": "Signal decision",
  "lifecycle-management": "Signal lifecycle",
  "audit-history": "Audit history",
};

function createStage(input: {
  id: PipelineStageId;
  status: PipelineStageResult["status"];
  provenance: EngineInput["provenance"];
  configVersion: string;
  dependencies: Record<string, "ready" | "degraded" | "unavailable">;
  summary: string;
  reasons?: string[];
  retryEligible?: boolean;
  clock: () => number;
}): PipelineStageResult {
  const startedAt = input.clock();
  const completedAt = input.clock();
  return {
    id: input.id,
    label: STAGE_LABELS[input.id],
    status: input.status,
    startedAt,
    completedAt,
    durationMs: Math.max(0, completedAt - startedAt),
    dependencyStatus: input.dependencies,
    failureReasons: input.reasons ?? [],
    retryEligible: input.retryEligible ?? false,
    provenance: input.provenance,
    configurationVersion: input.configVersion,
    summary: input.summary,
  };
}

function skippedStages(provenance: EngineInput["provenance"], configVersion: string, reason: string, clock: () => number): PipelineStageResult[] {
  const ids: PipelineStageId[] = ["market-regime", "economic-event-risk", "four-layer-analysis", "research-evidence", "candidate-generation", "independent-validation", "signal-quality-assurance", "signal-decision", "lifecycle-management", "audit-history"];
  return ids.map((id) => createStage({
    id,
    status: "skipped",
    provenance,
    configVersion,
    dependencies: { "market-data-quality": "unavailable" },
    summary: reason,
    clock,
  }));
}

function lifecycleStatus(signal: SignalAnalysis, report: ValidationReport, eventRisk: EventRisk | null): SignalLifecycleStatus {
  if (signal.signal === "NO TRADE") return report.status === "INSUFFICIENT_EVIDENCE" ? "INSUFFICIENT EVIDENCE" : "REJECTED";
  if (signal.validation.status !== "VALIDATED") return signal.validation.status === "INSUFFICIENT DATA" ? "INSUFFICIENT EVIDENCE" : "REJECTED";
  if (report.checks.some((check) => check.critical && check.status === "FAIL")) return "REJECTED";
  if (report.qualityStatus === "APPROVED_FOR_ANALYTICAL_DISPLAY" && eventRisk?.level !== "UNKNOWN" && eventRisk?.level !== "HIGH" && eventRisk?.level !== "EXTREME") {
    return "APPROVED_FOR_ANALYTICAL_DISPLAY";
  }
  return "CONDITIONALLY_APPROVED";
}

export function runSignalPipeline(input: SignalPipelineInput): SignalPipelineResult {
  const clock = input.now ?? (() => Date.now());
  const config = input.config ?? DEFAULT_CONFIG;
  const report = buildDataReport(input.engineInput, config);
  const failureReasons = [...report.critical, ...report.insufficient.map((timeframe) => `${timeframe} timeframe has insufficient completed bars.`)];
  const qualityStage = createStage({
    id: "market-data-quality",
    status: failureReasons.length ? "failed" : report.warnings.length ? "warning" : "completed",
    provenance: input.engineInput.provenance,
    configVersion: ENGINE_VERSION,
    dependencies: { feed: report.feed.connected && report.feed.fresh ? "ready" : "unavailable", timeframes: report.insufficient.length ? "degraded" : "ready" },
    summary: `${report.qualityScore}/100 · ${report.feed.connected ? "connected" : "disconnected"} · ${report.feed.fresh ? "fresh" : "stale"}`,
    reasons: failureReasons,
    retryEligible: report.feed.connected === false || report.feed.fresh === false || report.insufficient.length > 0,
    clock,
  });

  if (failureReasons.length > 0) {
    const reason = failureReasons.join(" ");
    return {
      status: "paused",
      stages: [qualityStage, ...skippedStages(input.engineInput.provenance, ENGINE_VERSION, `Not run because market data did not pass the initial gate. ${reason}`, clock)],
      failureReasons,
      retryEligible: qualityStage.retryEligible,
      signal: null,
      validationReport: null,
      recommendedStatus: "INSUFFICIENT EVIDENCE",
      dedupeKey: null,
      dataQuality: report.qualityScore,
    };
  }

  try {
    const signal = generateSignal(input.engineInput, config, input.previous);
    const validationReport = createValidationReport({
      engineInput: input.engineInput,
      signal,
      eventRisk: input.eventRisk,
      researchEvidence: input.researchEvidence,
      config,
    });
    const riskStatus = input.eventRisk === null || input.eventRisk.level === "UNKNOWN" ? "degraded" : "ready";
    const researchStatus = input.researchEvidence === null || input.researchEvidence.status === "rejected" ? "degraded" : "ready";
    const hardValidationFailure = validationReport.checks.some((check) => check.critical && check.status === "FAIL");
    const finalStatus = lifecycleStatus(signal, validationReport, input.eventRisk);
    const stages: PipelineStageResult[] = [
      qualityStage,
      createStage({ id: "market-regime", status: signal.analysis.regime.regime === "UNKNOWN" ? "warning" : "completed", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { "market-data-quality": "ready" }, summary: `${signal.analysis.regime.regime} · ${signal.analysis.regime.timeframe}`, clock }),
      createStage({ id: "economic-event-risk", status: riskStatus === "ready" ? "completed" : "warning", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { calendar: riskStatus }, summary: input.eventRisk?.level ?? "UNKNOWN · no event-risk result", reasons: input.eventRisk?.reasons ?? ["Event-risk data is unavailable; no normal-risk assumption was made."], clock }),
      createStage({ id: "four-layer-analysis", status: "completed", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { "market-data-quality": "ready" }, summary: `${signal.layerAgreement.valid}/4 valid layers · ${signal.layerAgreement.agreeing} aligned`, clock }),
      createStage({ id: "research-evidence", status: researchStatus === "ready" ? "completed" : "warning", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { registry: researchStatus }, summary: input.researchEvidence ? `${input.researchEvidence.status} · supplementary only; no effect on thresholds or direction` : "No active validated model supplied.", reasons: input.researchEvidence?.status === "rejected" ? [input.researchEvidence.reason] : [], clock }),
      createStage({ id: "candidate-generation", status: "completed", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { analysis: "ready" }, summary: signal.candidate ? `${signal.candidate} candidate; engine output ${signal.signal}` : "No directional candidate; NO TRADE preserved.", clock }),
      createStage({ id: "independent-validation", status: hardValidationFailure ? "failed" : validationReport.status === "VALIDATED" ? "completed" : "warning", provenance: signal.provenance, configVersion: validationReport.ruleSetVersion, dependencies: { indicators: "ready", marketData: "ready" }, summary: `${validationReport.status} · ${validationReport.checks.filter((check) => check.status === "PASS").length} checks passed`, reasons: validationReport.reasons, clock }),
      createStage({ id: "signal-quality-assurance", status: finalStatus === "APPROVED_FOR_ANALYTICAL_DISPLAY" ? "completed" : finalStatus === "CONDITIONALLY_APPROVED" ? "warning" : "failed", provenance: signal.provenance, configVersion: validationReport.ruleSetVersion, dependencies: { engineValidation: signal.validation.status === "VALIDATED" ? "ready" : "unavailable", independentAudit: hardValidationFailure ? "unavailable" : validationReport.status === "VALIDATED" ? "ready" : "degraded" }, summary: finalStatus, reasons: finalStatus === "REJECTED" || finalStatus === "INSUFFICIENT EVIDENCE" ? [...signal.validation.checks.filter((check) => check.ok === false).map((check) => check.detail), ...validationReport.reasons] : [], clock }),
      createStage({ id: "signal-decision", status: "completed", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { "signal-quality-assurance": finalStatus === "REJECTED" ? "unavailable" : finalStatus === "CONDITIONALLY_APPROVED" ? "degraded" : "ready" }, summary: signal.signal, clock }),
      createStage({ id: "lifecycle-management", status: "completed", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { decision: "ready" }, summary: finalStatus, clock }),
      createStage({ id: "audit-history", status: "skipped", provenance: signal.provenance, configVersion: signal.engineVersion, dependencies: { account: "unavailable" }, summary: "Waiting for secure account-scoped history storage.", clock }),
    ];
    const timeframeKeys = Object.fromEntries(
      (Object.keys(signal.snapshot.timeframes) as Timeframe[]).map((timeframe) => {
        const row = signal.snapshot.timeframes[timeframe];
        return [timeframe, { last: row.last, lastClose: row.lastClose }];
      }),
    ) as Record<Timeframe, { last: number | null; lastClose: number | null }>;
    const dedupeKey = buildSignalDedupeKey({
      instrument: signal.dataInstrument,
      direction: signal.signal,
      configHash: signal.snapshot.configHash,
      sessionKey: input.sessionKey,
      timeframes: timeframeKeys,
    });
    return { status: "completed", stages, failureReasons: [], retryEligible: false, signal, validationReport, recommendedStatus: finalStatus, dedupeKey, dataQuality: report.qualityScore };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Signal pipeline failed unexpectedly.";
    const failed = createStage({ id: "four-layer-analysis", status: "failed", provenance: input.engineInput.provenance, configVersion: ENGINE_VERSION, dependencies: { "market-data-quality": "ready" }, summary: message, reasons: [message], retryEligible: false, clock });
    return {
      status: "failed",
      stages: [qualityStage, failed, ...skippedStages(input.engineInput.provenance, ENGINE_VERSION, "Not run because an upstream analysis stage failed.", clock).slice(1)],
      failureReasons: [message],
      retryEligible: false,
      signal: null,
      validationReport: null,
      recommendedStatus: null,
      dedupeKey: null,
      dataQuality: report.qualityScore,
    };
  }
}