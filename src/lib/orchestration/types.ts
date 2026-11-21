import type { Provenance } from "@/lib/market/types";

export const SIGNAL_LIFECYCLE_STATUSES = [
  "DETECTED",
  "UNDER_VALIDATION",
  "APPROVED_FOR_ANALYTICAL_DISPLAY",
  "CONDITIONALLY_APPROVED",
  "ACTIVE",
  "UPDATED",
  "INVALIDATED",
  "EXPIRED",
  "REJECTED",
  "CANCELLED",
  "INSUFFICIENT EVIDENCE",
] as const;

export type SignalLifecycleStatus = (typeof SIGNAL_LIFECYCLE_STATUSES)[number];

export type PipelineStageId =
  | "market-data-quality"
  | "market-regime"
  | "economic-event-risk"
  | "four-layer-analysis"
  | "research-evidence"
  | "candidate-generation"
  | "independent-validation"
  | "signal-quality-assurance"
  | "signal-decision"
  | "lifecycle-management"
  | "audit-history";

export type PipelineStageStatus = "completed" | "warning" | "failed" | "skipped";

export interface PipelineStageResult {
  id: PipelineStageId;
  label: string;
  status: PipelineStageStatus;
  startedAt: number;
  completedAt: number;
  durationMs: number;
  dependencyStatus: Record<string, "ready" | "degraded" | "unavailable">;
  failureReasons: string[];
  retryEligible: boolean;
  provenance: Provenance;
  configurationVersion: string;
  summary: string;
}

export type PipelineRunStatus = "running" | "completed" | "failed" | "paused";

export interface SchedulerSettings {
  enabled: boolean;
  notificationsEnabled: boolean;
  intervalSeconds: number;
  cooldownSeconds: number;
  sessionStartMinute: number;
  sessionEndMinute: number;
  timeZone: string;
  outsideSessionPolicy: "monitor_only" | "pause";
}

export interface SessionWindow {
  active: boolean;
  startAt: number;
  endAt: number;
  sessionKey: string;
}

export interface ScheduleDecision {
  shouldRun: boolean;
  status: "idle" | "scanning" | "paused";
  reason: string;
  nextAt: number | null;
  cooldownRemainingMs: number;
  missedIntervals: number;
}

export interface SignalMonitorTarget {
  id: string;
  direction: "LONG" | "SHORT";
  status: SignalLifecycleStatus;
  expiresAt: number | null;
  invalidationLevel: number | null;
  targets: number[];
  entryZone: { low: number; high: number } | null;
  marketRegime: string;
  volatility: string | null;
  marketStructure: string | null;
  eventRisk: string | null;
}

export interface MonitorReading {
  nowMs: number;
  referencePrice: number | null;
  lastDataAtMs: number | null;
  connected: boolean;
  maxAgeMs: number;
  regime: string | null;
  volatility: string | null;
  marketStructure: string | null;
  eventRisk: string | null;
}

export interface MonitorDecision {
  state: "available" | "degraded" | "unavailable";
  nextStatus: SignalLifecycleStatus | null;
  condition: string | null;
  reason: string;
}