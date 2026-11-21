import type { EngineConfig } from "../engine/config";
import type { ConfluenceResult } from "../engine/ConfluenceEngine";
import type { LayerOutput } from "../engine/types";
import { VALIDATION_RULES } from "./rules";
import type { CheckStatus, ScoreAudit, ScoreContributionAudit } from "./types";

/** Recompute confluence from layers and configured base weights without calling the primary scorer. */
export function auditConfluence(layers: readonly LayerOutput[], actual: ConfluenceResult, config: EngineConfig): ScoreAudit {
  const issues: string[] = [];
  const duplicateEvidence: string[] = [];
  const directions = new Set<string>();
  const evidenceLayers = new Map<string, number>();
  const contradictions: string[] = [];
  const available = layers.filter((layer) => layer.status !== "UNAVAILABLE");
  const weightSum = available.reduce((sum, layer) => sum + config.weights[layer.id], 0);
  if (!Number.isFinite(weightSum) || weightSum <= 0) issues.push("Valid-layer weight sum is not finite and positive");
  if (new Set(layers.map((layer) => layer.id)).size !== layers.length) issues.push("Layer identifiers are duplicated");
  if (new Set(actual.contributions.map((row) => row.id)).size !== actual.contributions.length) issues.push("Primary contribution identifiers are duplicated");
  const contributions: ScoreContributionAudit[] = [];
  let bullish = 0;
  let bearish = 0;
  for (const layer of layers) {
    const valid = layer.status !== "UNAVAILABLE";
    const configuredWeight = config.weights[layer.id];
    if (!Number.isFinite(configuredWeight) || configuredWeight < 0) issues.push(`Layer ${layer.id} has invalid configured weight`);
    if (!Number.isFinite(layer.strength) || layer.strength < 0 || layer.strength > 1) issues.push(`Layer ${layer.id} strength falls outside [0, 1]`);
    const normalizedWeight = valid && weightSum > 0 ? configuredWeight / weightSum : 0;
    const bullishContribution = layer.direction === "BULLISH" ? 100 * normalizedWeight * layer.strength : 0;
    const bearishContribution = layer.direction === "BEARISH" ? 100 * normalizedWeight * layer.strength : 0;
    contributions.push({ layerId: layer.id, layerName: layer.name, configuredWeight, normalizedWeight, bullishContribution, bearishContribution, valid });
    if (valid && (layer.direction === "BULLISH" || layer.direction === "BEARISH")) directions.add(layer.direction);
    if (valid) {
      for (const observation of layer.observations) {
        const priorLayer = evidenceLayers.get(observation.id);
        if (priorLayer !== undefined) duplicateEvidence.push(`${observation.id} appears more than once (layers ${priorLayer} and ${layer.id})`);
        else evidenceLayers.set(observation.id, layer.id);
      }
      if (layer.conflicting.length) contradictions.push(`Layer ${layer.id} contains ${layer.conflicting.length} conflicting observation(s)`);
    }
    bullish += bullishContribution;
    bearish += bearishContribution;
    const primaryContribution = actual.contributions.find((row) => row.id === layer.id);
    if (!primaryContribution) issues.push(`Primary confluence omitted layer ${layer.id}`);
    else if (primaryContribution.valid !== valid || !Number.isFinite(primaryContribution.normalizedWeight) || Math.abs(primaryContribution.bullContribution - bullishContribution) > VALIDATION_RULES.numerical.absoluteTolerance || Math.abs(primaryContribution.bearContribution - bearishContribution) > VALIDATION_RULES.numerical.absoluteTolerance) {
      issues.push(`Primary contribution for layer ${layer.id} differs from the independent recomputation`);
    }
  }
  const expectedNet = bullish - bearish;
  const scoreRows = [actual.bullishScore, actual.bearishScore, actual.netScore];
  const normalizedWeightTotal = actual.contributions.filter((row) => row.valid).reduce((sum, row) => sum + row.normalizedWeight, 0);
  if (available.length && Math.abs(normalizedWeightTotal - 1) > VALIDATION_RULES.numerical.absoluteTolerance) issues.push("Primary normalized weights do not sum to 1 across valid layers");
  if (actual.validLayers !== available.length) issues.push("Primary valid-layer count differs from the independent count");
  if (!scoreRows.every(Number.isFinite)) issues.push("Primary confluence score contains a non-finite value");
  if (Math.abs(actual.bullishScore - bullish) > VALIDATION_RULES.numerical.absoluteTolerance) issues.push("Primary bullish score differs from the independent recomputation");
  if (Math.abs(actual.bearishScore - bearish) > VALIDATION_RULES.numerical.absoluteTolerance) issues.push("Primary bearish score differs from the independent recomputation");
  if (Math.abs(actual.netScore - expectedNet) > VALIDATION_RULES.numerical.absoluteTolerance) issues.push("Primary net score differs from the independent recomputation");
  if (bullish < 0 || bearish < 0 || bullish > 100 + 1e-9 || bearish > 100 + 1e-9) issues.push("Recomputed directional score falls outside [0, 100]");
  if (directions.size > 1) contradictions.push("Valid layers contain both bullish and bearish directions");
  const status: CheckStatus = issues.length || duplicateEvidence.length ? "FAIL" : contradictions.length ? "WARNING" : "PASS";
  return {
    status,
    expectedBullish: bullish,
    expectedBearish: bearish,
    actualBullish: actual.bullishScore,
    actualBearish: actual.bearishScore,
    expectedNet,
    actualNet: actual.netScore,
    contributions,
    duplicateEvidence,
    contradictions,
    issues,
  };
}