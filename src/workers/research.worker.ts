/// <reference lib="webworker" />
import { runExperiment, type ExperimentInput } from "@/lib/quant/experiment";
import type { QuantDataset } from "@/lib/quant/datasets";

/** Runs research experiments off the main thread. Cancellation terminates the worker. */
self.onmessage = (ev: MessageEvent<{ type: "run"; dataset: QuantDataset; input: ExperimentInput; nowMs: number }>) => {
  const { dataset, input, nowMs } = ev.data;
  try {
    const record = runExperiment(dataset, input, (stage, progress) => self.postMessage({ type: "progress", stage, progress }), nowMs);
    self.postMessage({ type: "done", record });
  } catch (e) {
    self.postMessage({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
