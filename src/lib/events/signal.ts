import { publishAppEvent } from "./bus";
import type { PipelineStageResult } from "@/lib/orchestration/types";

export type SignalRunPhase = "started" | "completed" | "failed" | "paused" | "skipped";

/** Publishes the lifecycle of one real orchestration run. */
export function publishSignalRunEvent(runKey: string, phase: SignalRunPhase, description: string): void {
  const titles: Record<SignalRunPhase, string> = {
    started: "Signal generation started",
    completed: "Signal run completed",
    failed: "Signal run failed",
    paused: "Signal run paused",
    skipped: "Signal run skipped",
  };
  publishAppEvent({
    key: runKey,
    type: `signal.run.${phase}`,
    category: "signal",
    source: "SignalOrchestrator",
    title: titles[phase],
    description,
    state: phase === "started" ? "started" : phase === "completed" ? "completed" : phase === "failed" ? "failed" : "warning",
  });
}

/**
 * Publishes each pipeline stage result exactly as the orchestrator recorded it
 * (pure analysis stages complete synchronously, so these follow the run start).
 * The run activity shows progress; each stage is also its own history event.
 */
export function publishSignalStages(runKey: string, stages: PipelineStageResult[]): void {
  stages.forEach((stage, index) => {
    publishAppEvent({
      key: runKey,
      type: `signal.stage.${stage.id}`,
      category: "signal",
      source: "SignalOrchestrator",
      title: stage.label,
      description: stage.summary,
      state: stage.status === "failed" ? "failed" : stage.status === "warning" ? "warning" : stage.status === "skipped" ? "info" : "completed",
      stage: { index: index + 1, total: stages.length, label: stage.label },
      timestamp: stage.completedAt,
      // Stage events keep the run activity open until the run itself completes.
      done: false,
    });
  });
}
