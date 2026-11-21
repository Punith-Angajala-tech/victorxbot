import type { EngineConfig } from "./config";
import type { LayerId, LayerOutput, Side } from "./types";

export interface LayerContribution {
  id: LayerId;
  name: string;
  weight: number;
  /** Weight renormalised over valid layers. */
  normalizedWeight: number;
  direction: LayerOutput["direction"];
  strength: number;
  bullContribution: number;
  bearContribution: number;
  valid: boolean;
}

export interface ConfluenceResult {
  contributions: LayerContribution[];
  validLayers: number;
  /** 0–100. Σ normalised weight × strength over bullish layers. Not a probability. */
  bullishScore: number;
  bearishScore: number;
  /** bullish − bearish, −100…+100. */
  netScore: number;
  dominant: Side | null;
  agreeing: number;
  opposing: number;
  neutral: number;
  /** 0–1: |net| / 100. */
  strength: number;
  conflicts: string[];
  explanation: string[];
}

/**
 * Weighted four-layer confluence. Unavailable layers are excluded from the denominator, so
 * missing layers can never add evidence; they only reduce how many layers can agree.
 */
export function computeConfluence(layers: LayerOutput[], cfg: EngineConfig): ConfluenceResult {
  const valid = layers.filter((l) => l.status !== "UNAVAILABLE");
  const wSum = valid.reduce((s, l) => s + cfg.weights[l.id], 0);
  const contributions: LayerContribution[] = layers.map((l) => {
    const isValid = l.status !== "UNAVAILABLE";
    const nw = isValid && wSum > 0 ? cfg.weights[l.id] / wSum : 0;
    return {
      id: l.id,
      name: l.name,
      weight: cfg.weights[l.id],
      normalizedWeight: nw,
      direction: l.direction,
      strength: l.strength,
      bullContribution: l.direction === "BULLISH" ? 100 * nw * l.strength : 0,
      bearContribution: l.direction === "BEARISH" ? 100 * nw * l.strength : 0,
      valid: isValid,
    };
  });
  const bullishScore = contributions.reduce((s, c) => s + c.bullContribution, 0);
  const bearishScore = contributions.reduce((s, c) => s + c.bearContribution, 0);
  const netScore = bullishScore - bearishScore;
  const dominant: Side | null = netScore > 0 ? "bullish" : netScore < 0 ? "bearish" : null;
  const dirKey = dominant === "bullish" ? "BULLISH" : dominant === "bearish" ? "BEARISH" : null;
  const agreeing = dirKey ? valid.filter((l) => l.direction === dirKey).length : 0;
  const opposing = dirKey ? valid.filter((l) => l.direction !== dirKey && l.direction !== "NEUTRAL").length : 0;
  const neutral = valid.filter((l) => l.direction === "NEUTRAL").length;
  const conflicts = dirKey ? valid.filter((l) => l.direction !== dirKey && l.direction !== "NEUTRAL").map((l) => `Layer ${l.id} (${l.name}) is ${l.direction.toLowerCase()}`) : [];
  for (const l of valid) for (const o of l.conflicting.slice(0, 2)) conflicts.push(`L${l.id}: ${o.label} is ${o.vote}`);

  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const explanation = [
    `Valid layers: ${valid.length}/4. Weights renormalised over valid layers (Σ base weight ${wSum.toFixed(2)}).`,
    ...contributions.map((c) =>
      !c.valid
        ? `L${c.id} ${c.name}: unavailable — excluded, contributes 0.`
        : `L${c.id} ${c.name}: ${c.direction.toLowerCase()}, strength ${pct(c.strength)} × weight ${pct(c.normalizedWeight)} = ${(c.bullContribution || c.bearContribution).toFixed(1)} ${c.direction === "BULLISH" ? "bullish" : c.direction === "BEARISH" ? "bearish" : "(neutral, 0)"}`,
    ),
    `Bullish ${bullishScore.toFixed(1)} − bearish ${bearishScore.toFixed(1)} = net ${netScore >= 0 ? "+" : ""}${netScore.toFixed(1)}.`,
  ];
  return { contributions, validLayers: valid.length, bullishScore, bearishScore, netScore, dominant, agreeing, opposing, neutral, strength: Math.abs(netScore) / 100, conflicts, explanation };
}
