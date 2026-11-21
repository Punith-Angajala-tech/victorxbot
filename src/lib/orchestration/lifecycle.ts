import type { SignalLifecycleStatus } from "./types";

export type SignalRecommendation = "APPROVED_FOR_ANALYTICAL_DISPLAY" | "CONDITIONALLY_APPROVED" | "REJECTED" | "INSUFFICIENT EVIDENCE";

export function isRecommendationConsistent(input: {
  direction: "LONG" | "SHORT" | "NO TRADE";
  recommendation: SignalRecommendation;
  engineValidation: string | null;
  reportStatus: string | null;
  qualityStatus: string | null;
  criticalFailure: boolean;
}): boolean {
  if (input.direction === "NO TRADE") return input.recommendation === "REJECTED" || input.recommendation === "INSUFFICIENT EVIDENCE";
  if (input.recommendation === "APPROVED_FOR_ANALYTICAL_DISPLAY") {
    return input.engineValidation === "VALIDATED" && input.reportStatus === "VALIDATED" && input.qualityStatus === "APPROVED_FOR_ANALYTICAL_DISPLAY" && !input.criticalFailure;
  }
  if (input.recommendation === "CONDITIONALLY_APPROVED") {
    return input.engineValidation === "VALIDATED" && !input.criticalFailure;
  }
  if (input.recommendation === "INSUFFICIENT EVIDENCE") {
    return input.engineValidation === "INSUFFICIENT DATA" || input.reportStatus === "INSUFFICIENT_EVIDENCE";
  }
  return input.engineValidation !== "VALIDATED" || input.criticalFailure;
}

const ALLOWED_TRANSITIONS: Record<SignalLifecycleStatus, readonly SignalLifecycleStatus[]> = {
  DETECTED: ["UNDER_VALIDATION", "REJECTED", "INSUFFICIENT EVIDENCE", "CANCELLED"],
  UNDER_VALIDATION: ["APPROVED_FOR_ANALYTICAL_DISPLAY", "CONDITIONALLY_APPROVED", "REJECTED", "INSUFFICIENT EVIDENCE", "CANCELLED"],
  APPROVED_FOR_ANALYTICAL_DISPLAY: ["ACTIVE", "UPDATED", "INVALIDATED", "EXPIRED", "CANCELLED"],
  CONDITIONALLY_APPROVED: ["ACTIVE", "UPDATED", "INVALIDATED", "EXPIRED", "CANCELLED"],
  ACTIVE: ["UPDATED", "INVALIDATED", "EXPIRED", "CANCELLED"],
  UPDATED: ["ACTIVE", "INVALIDATED", "EXPIRED", "CANCELLED"],
  INVALIDATED: [],
  EXPIRED: [],
  REJECTED: [],
  CANCELLED: [],
  "INSUFFICIENT EVIDENCE": [],
};

export interface LifecycleTransition {
  previousStatus: SignalLifecycleStatus | null;
  newStatus: SignalLifecycleStatus;
  occurredAt: number;
  reason: string;
  triggeringEvent: string;
  marketDataRef: Record<string, unknown>;
  validationRef: Record<string, unknown>;
}

export function canTransitionSignalStatus(from: SignalLifecycleStatus, to: SignalLifecycleStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function createLifecycleTransition(input: {
  previousStatus: SignalLifecycleStatus | null;
  newStatus: SignalLifecycleStatus;
  occurredAt: number;
  reason: string;
  triggeringEvent: string;
  marketDataRef?: Record<string, unknown>;
  validationRef?: Record<string, unknown>;
}): LifecycleTransition {
  if (input.previousStatus !== null && !canTransitionSignalStatus(input.previousStatus, input.newStatus)) {
    throw new Error(`Illegal signal lifecycle transition: ${input.previousStatus} → ${input.newStatus}`);
  }
  return {
    previousStatus: input.previousStatus,
    newStatus: input.newStatus,
    occurredAt: input.occurredAt,
    reason: input.reason,
    triggeringEvent: input.triggeringEvent,
    marketDataRef: input.marketDataRef ?? {},
    validationRef: input.validationRef ?? {},
  };
}