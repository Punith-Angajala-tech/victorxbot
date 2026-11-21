import type { Candle } from "../market/types";
import { makeDataset } from "./datasets";
import { computeFeatures, currentSchemaHash } from "./features";
import { rehydrate } from "./ml/models";
import { artifactChecksum, type RegistryState } from "./registry";
import { TF_SECONDS, type Timeframe } from "../engine/types";

/**
 * Controlled research → signal-engine interface. Only the active, validated, checksum-verified
 * model contributes, and only as supplementary evidence: it never changes four-layer
 * thresholds or the LONG / SHORT / NO TRADE decision.
 */

export interface ResearchEvidence {
  modelId: string;
  label: string;
  version: number;
  featureSchemaHash: string;
  timeframe: string;
  probabilityUp: number | null;
  direction: "BULLISH" | "BEARISH" | "NEUTRAL" | null;
  status: "provided" | "rejected";
  reason: string;
  influencesDecision: false;
  at: number;
}

export const MAX_MODEL_AGE_MS = 30 * 86_400_000;

export function researchEvidence(reg: RegistryState, candlesByTf: Partial<Record<Timeframe, Candle[]>>, nowMs: number): ResearchEvidence | null {
  const e = reg.entries.find((x) => x.modelId === reg.activeId);
  if (!e) return null;
  const base = { modelId: e.modelId, label: e.label, version: e.version, featureSchemaHash: e.featureSchemaHash, timeframe: e.timeframe, probabilityUp: null, direction: null, influencesDecision: false as const, at: nowMs };
  const reject = (reason: string): ResearchEvidence => ({ ...base, status: "rejected", reason });
  if (e.status !== "validated") return reject("Model is not validated");
  if (artifactChecksum(e.artifact) !== e.checksum) return reject("Model artifact checksum mismatch — artifact corrupted");
  if (nowMs - e.trainedAt > MAX_MODEL_AGE_MS) return reject("Model is older than 30 days — outdated");
  if (currentSchemaHash(e.features) !== e.featureSchemaHash) return reject("Feature schema changed since training");
  const candles = candlesByTf[e.timeframe as Timeframe];
  if (!candles || candles.length < 150) return reject(`Not enough completed ${e.timeframe} bars for features`);
  const interval = TF_SECONDS[e.timeframe as Timeframe] ?? 60;
  if (nowMs / 1000 - (candles[candles.length - 1]!.time + interval) > 3 * interval) return reject(`Latest completed ${e.timeframe} bar is stale`);
  let predict: (x: number[]) => number;
  try {
    predict = rehydrate(e.type, e.artifact);
  } catch (err) {
    return reject(err instanceof Error ? err.message : "Artifact unreadable");
  }
  const fs = computeFeatures(makeDataset({ label: "live", source: "live", provenance: "live", timeframe: e.timeframe as Timeframe, candles, retrievedAt: nowMs, note: "" }));
  const t = candles.length - 1;
  const x: number[] = [];
  for (const f of e.features) {
    const v = fs.columns[f]?.[t];
    if (v === null || v === undefined) return reject(`Feature ${f} unavailable on the latest bar`);
    x.push(v);
  }
  const p = predict(x.map((v, j) => (v - e.standardiser.mean[j]!) / e.standardiser.std[j]!));
  return { ...base, status: "provided", probabilityUp: p, direction: p >= 0.55 ? "BULLISH" : p <= 0.45 ? "BEARISH" : "NEUTRAL", reason: "Supplementary research evidence — does not change the four-layer decision" };
}
