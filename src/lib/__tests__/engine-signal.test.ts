import { describe, expect, it } from "vitest";
import fixture from "../quant/datasets/paxg-1m-2026-11-18_20.json";
import { DEFAULT_CONFIG, resolveConfig } from "../engine/config";
import { computeConfluence } from "../engine/ConfluenceEngine";
import { calculateLevels, checkLevelConsistency } from "../engine/PriceLevelCalculationService";
import { buildReplayInput, DEFAULT_REPLAY, REPLAY_CONFIG } from "../engine/research/ResearchEvaluator";
import { buildLayer } from "../engine/scoring";
import { decideSignal } from "../engine/SignalDecisionEngine";
import { analyzeMarket, generateSignal, type MarketAnalysis } from "../engine/SignalGenerationOrchestrator";
import { validateSignal } from "../engine/SignalValidationEngine";
import { aggregateCompleted } from "../engine/timeframes";
import type { LayerId, LayerOutput, Vote } from "../engine/types";
import type { Candle } from "../market/types";

const candles: Candle[] = (fixture as { rows: number[][] }).rows.map((r) => ({ time: r[0]!, open: r[1]!, high: r[2]!, low: r[3]!, close: r[4]!, volume: r[5]! }));

/** A layer whose observations net to `net` (−1…1) in the given weight, or unavailable. */
function layer(id: LayerId, vote: Vote | "unavailable", strength = 1): LayerOutput {
  const obs =
    vote === "unavailable" || vote === "neutral"
      ? [{ id: "n", label: "n", vote: "neutral" as const, weight: 1, detail: "" }]
      : [
          { id: "a", label: "a", vote, weight: strength, detail: "" },
          { id: "b", label: "b", vote: "neutral" as const, weight: 1 - strength, detail: "" },
        ];
  return buildLayer({ id, name: `L${id}`, observations: obs, dataQuality: 1, status: vote === "unavailable" ? "UNAVAILABLE" : "VALID", statusReason: vote === "unavailable" ? "test" : null, threshold: 0.2, method: "", nowMs: 0, data: {} });
}

const base = analyzeMarket(buildReplayInput(candles, 2999, DEFAULT_REPLAY), REPLAY_CONFIG);

/** A real analysis with synthetic layers, clean data, passing filters and a trending regime. */
function scenario(layers: LayerOutput[], patch: Partial<MarketAnalysis> = {}): MarketAnalysis {
  return {
    ...base,
    data: { ...base.data, critical: [], insufficient: [] },
    regime: { ...base.regime, regime: "WEAK UPTREND", reason: "test" },
    session: { ...base.session, checks: base.session.checks.map((c) => ({ ...c, ok: true })), pass: true },
    layers: layers as MarketAnalysis["layers"],
    confluence: computeConfluence(layers, DEFAULT_CONFIG),
    ...patch,
  };
}

describe("confluence scoring", () => {
  it("weights 25/30/25/20 and renormalises over valid layers only", () => {
    const c = computeConfluence([layer(1, "bullish", 1), layer(2, "bullish", 0.5), layer(3, "bearish", 1), layer(4, "unavailable")], DEFAULT_CONFIG);
    // valid weight 0.8 → L1 0.3125, L2 0.375, L3 0.3125
    expect(c.bullishScore).toBeCloseTo(100 * (0.3125 + 0.375 * 0.5), 10);
    expect(c.bearishScore).toBeCloseTo(31.25, 10);
    expect(c.validLayers).toBe(3);
    expect(c.agreeing).toBe(2);
    expect(c.opposing).toBe(1);
    expect(c.contributions[3]!.bullContribution).toBe(0);
  });

  it("missing layers cannot contribute positive evidence", () => {
    const all = computeConfluence([layer(1, "bullish", 0.5), layer(2, "bullish", 0.5), layer(3, "bullish", 0.5), layer(4, "unavailable")], DEFAULT_CONFIG);
    expect(all.bullishScore).toBeCloseTo(50, 10);
    const none = computeConfluence([layer(1, "unavailable"), layer(2, "unavailable"), layer(3, "unavailable"), layer(4, "unavailable")], DEFAULT_CONFIG);
    expect(none.bullishScore).toBe(0);
    expect(none.bearishScore).toBe(0);
    expect(none.dominant).toBeNull();
  });
});

describe("signal decision thresholds", () => {
  const strongBull = () => [layer(1, "bullish"), layer(2, "bullish"), layer(3, "bullish"), layer(4, "bullish")];

  it("issues LONG only when every condition holds", () => {
    const d = decideSignal(scenario(strongBull()), DEFAULT_CONFIG);
    expect(d.outcome).toBe("LONG");
    expect(d.failed).toHaveLength(0);
  });

  it("directional evidence below 70 is NO TRADE", () => {
    const a = scenario([layer(1, "bullish", 0.69), layer(2, "bullish", 0.69), layer(3, "bullish", 0.69), layer(4, "bullish", 0.69)]);
    expect(a.confluence.bullishScore).toBeCloseTo(69, 6);
    const d = decideSignal(a, DEFAULT_CONFIG);
    expect(d.outcome).toBe("NO TRADE");
    expect(d.candidate).toBe("LONG");
    expect(d.failed.map((f) => f.id)).toEqual(["evidence"]);
  });

  it("needs at least 3 agreeing layers", () => {
    const d = decideSignal(scenario([layer(1, "bullish"), layer(2, "bullish"), layer(3, "neutral"), layer(4, "neutral")]), DEFAULT_CONFIG);
    expect(d.outcome).toBe("NO TRADE");
    expect(d.failed.map((f) => f.id)).toContain("agreement");
  });

  it("an opposing layer is conflicting evidence", () => {
    const d = decideSignal(scenario([layer(1, "bullish"), layer(2, "bullish"), layer(3, "bullish"), layer(4, "bearish", 0.3)]), DEFAULT_CONFIG);
    expect(d.outcome).toBe("NO TRADE");
    expect(d.failed.map((f) => f.id)).toContain("conflict");
  });

  it("any critical data failure forbids a signal regardless of evidence", () => {
    const a = scenario(strongBull());
    const d = decideSignal({ ...a, data: { ...a.data, critical: ["Feed stale"] } }, DEFAULT_CONFIG);
    expect(d.outcome).toBe("NO TRADE");
    expect(d.failed.map((f) => f.id)).toEqual(["data-integrity"]);
  });

  it("thresholds are configurable", () => {
    const a = scenario([layer(1, "bullish", 0.69), layer(2, "bullish", 0.69), layer(3, "bullish", 0.69), layer(4, "bullish", 0.69)]);
    expect(decideSignal(a, resolveConfig({ decision: { minEvidenceScore: 60 } })).outcome).toBe("LONG");
  });

  it("bearish evidence never produces LONG", () => {
    const d = decideSignal(scenario([layer(1, "bearish"), layer(2, "bearish"), layer(3, "bearish"), layer(4, "bearish")]), DEFAULT_CONFIG);
    expect(d.outcome).toBe("SHORT");
  });
});

describe("independent validation", () => {
  const strongBull = () => scenario([layer(1, "bullish"), layer(2, "bullish"), layer(3, "bullish"), layer(4, "bullish")]);

  it("withdraws a LONG against a strong downtrend", () => {
    const a = { ...strongBull(), regime: { ...base.regime, regime: "STRONG DOWNTREND" as const } };
    const v = validateSignal({ analysis: a, decision: decideSignal(a, DEFAULT_CONFIG), levels: null, previous: [], snapshotHash: "x", cfg: DEFAULT_CONFIG });
    expect(v.status).toBe("REJECTED");
    expect(v.checks.find((c) => c.id === "regime")!.ok).toBe(false);
  });

  it("rejects an identical data snapshot as a duplicate", () => {
    const a = strongBull();
    const v = validateSignal({ analysis: a, decision: decideSignal(a, DEFAULT_CONFIG), levels: null, previous: [{ id: "VX-1", signal: "LONG", createdAt: 0, snapshotHash: "same", reference: null }], snapshotHash: "same", cfg: DEFAULT_CONFIG });
    expect(v.checks.find((c) => c.id === "duplication")!.ok).toBe(false);
    expect(v.status).not.toBe("VALIDATED");
  });

  it("classifies missing history as INSUFFICIENT DATA", () => {
    const a = strongBull();
    const b = { ...a, data: { ...a.data, insufficient: ["4h" as const] } };
    expect(validateSignal({ analysis: b, decision: decideSignal(b, DEFAULT_CONFIG), levels: null, previous: [], snapshotHash: "x", cfg: DEFAULT_CONFIG }).status).toBe("INSUFFICIENT DATA");
  });
});

describe("price levels", () => {
  it("orders invalidation < entry zone < T1 < T2 for a long and computes R:R from T1", () => {
    const l = calculateLevels({ direction: "bullish", reference: 4000, atr: 2, structure: base.structure, liquidity: [] }, DEFAULT_CONFIG);
    expect(l.available).toBe(true);
    expect(l.entryZone).toEqual({ low: 3999.4, high: 4000 });
    expect(l.invalidation!.price).toBeLessThan(l.entryZone!.low);
    expect(l.target1!.price).toBeGreaterThan(l.entryZone!.high);
    expect(l.target2!.price).toBeGreaterThan(l.target1!.price);
    expect(l.riskReward).toBeCloseTo(Math.abs(l.target1!.price - l.entryMid!) / l.risk!, 1);
  });

  it("rejects inconsistent levels", () => {
    const issues = checkLevelConsistency({ direction: "bullish", entryZone: { low: 100, high: 101 }, invalidation: { price: 102, method: "" }, target1: { price: 99, method: "" }, target2: { price: 98, method: "" }, riskReward: 0.5 }, 1);
    expect(issues).toEqual(["Invalidation not below the entry zone", "Target 1 not above the entry zone", "Target 2 not beyond Target 1", "Risk-to-reward 0.50 below 1"]);
  });

  it("marks levels unavailable without a validated reference price", () => {
    expect(calculateLevels({ direction: "bullish", reference: null, atr: 2, structure: base.structure, liquidity: [] }, DEFAULT_CONFIG).available).toBe(false);
  });
});

describe("end-to-end on historical PAXG data", () => {
  const input = buildReplayInput(candles, 2400, DEFAULT_REPLAY);

  it("is reproducible: same snapshot → same ID, hash and scores", () => {
    const a = generateSignal(input, REPLAY_CONFIG);
    const b = generateSignal(input, REPLAY_CONFIG);
    expect(b.id).toBe(a.id);
    expect(b.snapshotHash).toBe(a.snapshotHash);
    expect(b.evidenceScore).toBe(a.evidenceScore);
    expect(b.signal).toBe(a.signal);
  });

  it("ignores future and still-forming bars (no look-ahead)", () => {
    const nowSec = input.nowMs / 1000;
    const future = candles.slice(0, 2500).slice(-(DEFAULT_REPLAY.windowBars + 100));
    const leaky = {
      ...input,
      timeframes: {
        ...input.timeframes,
        "1m": { ...input.timeframes["1m"], candles: [...input.timeframes["1m"].candles, ...candles.slice(2401, 2500)] },
        "5m": { ...input.timeframes["5m"], candles: [...input.timeframes["5m"].candles, ...aggregateCompleted(future, "5m", nowSec + 6000).candles.filter((c) => c.time >= nowSec)] },
      },
    };
    const clean = generateSignal(input, REPLAY_CONFIG);
    const withFuture = generateSignal(leaky, REPLAY_CONFIG);
    expect(withFuture.snapshotHash).toBe(clean.snapshotHash);
    expect(withFuture.evidenceScore).toBe(clean.evidenceScore);
    expect(withFuture.analysis.layers.map((l) => l.direction)).toEqual(clean.analysis.layers.map((l) => l.direction));
  });

  it("marks Layer 4 unavailable without ticks instead of inventing them", () => {
    const s = generateSignal(input, REPLAY_CONFIG);
    expect(s.analysis.layers[3].status).toBe("UNAVAILABLE");
    expect(s.analysis.confluence.contributions[3]!.bullContribution + s.analysis.confluence.contributions[3]!.bearContribution).toBe(0);
  });

  it("without 1h/4h history the live configuration returns NO TRADE · INSUFFICIENT DATA", () => {
    const s = generateSignal(input, DEFAULT_CONFIG);
    expect(s.signal).toBe("NO TRADE");
    expect(s.validation.status).toBe("INSUFFICIENT DATA");
    expect(s.levels).toBeNull();
    expect(s.decision.failed.find((f) => f.id === "history")!.detail).toContain("1h 24/400, 4h 5/400");
  });

  it("a stale feed is a critical failure", () => {
    const s = generateSignal({ ...input, lastTickAt: input.nowMs - 10_000 }, REPLAY_CONFIG);
    expect(s.signal).toBe("NO TRADE");
    expect(s.analysis.data.critical.some((c) => c.startsWith("Feed stale"))).toBe(true);
  });

  it("drops duplicate and out-of-order bars before analysis", () => {
    const c1 = input.timeframes["1m"].candles;
    const messy = [...c1.slice(0, 100), c1[99]!, c1[50]!, ...c1.slice(100)];
    const s = analyzeMarket({ ...input, timeframes: { ...input.timeframes, "1m": { ...input.timeframes["1m"], candles: messy } } }, REPLAY_CONFIG);
    expect(s.data.timeframes["1m"].duplicates).toBe(1);
    expect(s.data.timeframes["1m"].outOfOrder).toBe(1);
    expect(s.data.timeframes["1m"].candles.length).toBe(c1.length);
  });
});
