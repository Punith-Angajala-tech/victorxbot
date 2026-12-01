import { describe, expect, it } from "vitest";
import fixture from "../quant/datasets/paxg-1m-2026-11-18_20.json";
import { DEFAULT_CONFIG } from "../engine/config";
import { buildReplayInput, DEFAULT_REPLAY, REPLAY_CONFIG } from "../engine/research/ResearchEvaluator";
import { analyzeMarket, type MarketAnalysis } from "../engine/SignalGenerationOrchestrator";
import {
  assessCost, calculateEntry, calculateStop, calculateTargets, checkOrdering, deepMerge, detectLiquiditySweep, detectRangeRotation, detectSetups,
  detectTrendContinuation, evaluateGate, netRewardRisk, resolveScalperConfig, runScalperScan, SCALPER_CONFIG, scalperEngineConfig, analyzeTimeframes,
  type EvaluatedCandidate, type ScalperStage, type SetupCandidate,
} from "../engine/scalper";
import type { EngineInput } from "../engine/types";
import type { Candle } from "../market/types";

const candles: Candle[] = (fixture as { rows: number[][] }).rows.map((r) => ({ time: r[0]!, open: r[1]!, high: r[2]!, low: r[3]!, close: r[4]!, volume: r[5]! }));
const base = analyzeMarket(buildReplayInput(candles, 2999, DEFAULT_REPLAY), REPLAY_CONFIG);
const cfg = SCALPER_CONFIG;
const ATR = 2;

function setup(side: "bullish" | "bearish", anchor: number, inv: number | null, extra: Partial<SetupCandidate> = {}): SetupCandidate {
  return {
    candidateId: `T-${side}`, family: "TREND_CONTINUATION", side, detectedAt: 0, sourceCandles: [], supporting: ["a", "b", "c"], conflicting: [], ageBars: 1,
    entryCondition: "", invalidationCondition: "", entryAnchor: { price: anchor, source: "test", timeframe: "5m" },
    structuralInvalidation: inv === null ? null : { price: inv, source: "swing", timeframe: "5m" }, dataQuality: 1, configVersion: cfg.version, ...extra,
  };
}

describe("scalper configuration", () => {
  it("is versioned separately and never mutates DEFAULT_CONFIG", () => {
    const before = JSON.stringify(DEFAULT_CONFIG);
    const e = scalperEngineConfig();
    expect(cfg.version).toBe("scalper-1.0.0");
    expect(e.requiredTimeframes).toEqual(["1m", "5m", "15m", "1h"]);
    expect(DEFAULT_CONFIG.requiredTimeframes).toContain("4h");
    expect(JSON.stringify(DEFAULT_CONFIG)).toBe(before);
  });
  it("deep merge keeps untouched nested keys", () => {
    const e = scalperEngineConfig();
    expect(e.minBars["1h"]).toBe(210);
    expect(e.session.primary.label).toBe("19:00–22:00 IST");
    const r = resolveScalperConfig({ stop: { bufferAtr: 0.3 } });
    expect(r.stop).toEqual({ bufferAtr: 0.3, minRiskAtr: 0.5, maxRiskAtr: 2.5 });
    expect(deepMerge({ a: { b: 1, c: 2 } }, { a: { c: 3 } })).toEqual({ a: { b: 1, c: 3 } });
  });
});

describe("entry engine", () => {
  const quote = { reference: 100.1, bid: 100.05, ask: 100.15, spread: 0.1 };
  it("uses the ask for BUY and never a better-than-market reference", () => {
    const e = calculateEntry(setup("bullish", 100, 98), quote, ATR, cfg);
    expect(e.quoteSide).toBe("ask");
    expect(e.zoneLow).toBeCloseTo(99.75);
    expect(e.zoneHigh).toBeCloseTo(100.25);
    expect(e.preferred).toBeCloseTo(100.15);
    expect(e.valid).toBe(true);
  });
  it("discards a setup that moved beyond the allowed deviation", () => {
    const e = calculateEntry(setup("bullish", 100, 98), { reference: 101.6, bid: 101.55, ask: 101.65, spread: 0.1 }, ATR, cfg);
    expect(e.valid).toBe(false);
  });
  it("rejects when price is already through invalidation", () => {
    const e = calculateEntry(setup("bullish", 100, 100.2), quote, ATR, cfg);
    expect(e.valid).toBe(false);
  });
  it("rejects stale setups", () => {
    expect(calculateEntry(setup("bullish", 100, 98, { ageBars: 99 }), quote, ATR, cfg).reason).toBe("Setup is stale");
  });
});

describe("stop-loss engine", () => {
  const quote = { reference: 100.1, bid: 100.05, ask: 100.15, spread: 0.1 };
  it("places SL beyond structure with ATR + spread buffer", () => {
    const s = setup("bullish", 100, 98.5);
    const e = calculateEntry(s, quote, ATR, cfg);
    const sl = calculateStop(s, e, ATR, 0.1, cfg, 0);
    expect(sl.valid).toBe(true);
    expect(sl.price).toBeCloseTo(98.5 - 0.4 - 0.1);
  });
  it("rejects missing structural invalidation instead of a generic fallback", () => {
    const s = setup("bullish", 100, null);
    expect(calculateStop(s, calculateEntry(s, quote, ATR, cfg), ATR, 0.1, cfg, 0).valid).toBe(false);
  });
  it("rejects stops that are too tight or too wide", () => {
    const tight = setup("bullish", 100, 99.9);
    expect(calculateStop(tight, calculateEntry(tight, quote, ATR, cfg), ATR, 0.1, cfg, 0).valid).toBe(false);
    const wide = setup("bullish", 100, 90);
    expect(calculateStop(wide, calculateEntry(wide, quote, ATR, cfg), ATR, 0.1, cfg, 0).reason).toMatch(/too wide/);
  });
});

describe("target engine and costs", () => {
  const levels = [{ price: 103, basis: "5m buy-side" }, { price: 105, basis: "15m resistance" }, { price: 99, basis: "below" }];
  it("orders TP1 before TP2 in signal direction", () => {
    const t = calculateTargets("bullish", 100, 1.5, levels, ATR, 0.2, cfg);
    expect(t.valid).toBe(true);
    expect(t.tp1!.price).toBe(103);
    expect(t.tp2!.price).toBe(105);
    expect(t.tp1!.rewardRisk).toBeCloseTo(2);
  });
  it("does not fabricate TP2 when no structural target exists", () => {
    const t = calculateTargets("bullish", 100, 1.5, [{ price: 103, basis: "x" }], ATR, 0.2, cfg);
    expect(t.valid).toBe(false);
    expect(t.tp2).toBeNull();
  });
  it("labels projected targets only when explicitly allowed", () => {
    const t = calculateTargets("bullish", 100, 1.5, [{ price: 103, basis: "x" }], ATR, 0.2, resolveScalperConfig({ targets: { allowProjectedTargets: true } }));
    expect(t.tp2!.kind).toBe("projected");
  });
  it("net reward/risk deducts cost from reward and adds it to risk", () => {
    expect(netRewardRisk(3, 1.5, 0.2)).toBeCloseTo(2.8 / 1.7);
  });
  it("rejects wide spreads relative to ATR", () => {
    const stop = { valid: true, reason: null, price: 98, structuralSource: "x", bufferMethod: "", atr: ATR, timeframe: "5m" as const, riskDistance: 2, computedAt: 0 };
    expect(assessCost(0.5, ATR, 100, stop, { price: 104, basis: "", kind: "structural", distance: 4, rewardRisk: 2, netRewardRisk: 0, valid: true }, cfg).valid).toBe(false);
    expect(assessCost(null, ATR, 100, stop, null, cfg).valid).toBe(false);
  });
  it("ordering check catches inverted levels", () => {
    const e = calculateEntry(setup("bullish", 100, 98), { reference: 100, bid: 99.95, ask: 100.05, spread: 0.1 }, ATR, cfg);
    expect(checkOrdering("bullish", e, 98, 103, 105)).toEqual([]);
    expect(checkOrdering("bullish", e, 101, 103, 102).length).toBe(2);
    expect(checkOrdering("bearish", e, 98, 103, 105).length).toBeGreaterThan(0);
  });
});

function patched(p: Partial<MarketAnalysis>): MarketAnalysis {
  return { ...base, ...p };
}

describe("setup detection", () => {
  it("detects trend continuation from 15m trend + 5m BOS + pullback", () => {
    const s5 = base.structure["5m"];
    const t = s5.swings.at(-1)?.time ?? 1000;
    const structure = {
      ...base.structure,
      "15m": { ...base.structure["15m"], trend: "bullish" as const },
      "5m": { ...s5, lastEvent: { type: "BOS" as const, direction: "bullish" as const, price: 101, time: t - 300, index: 0, timeframe: "5m" as const, method: "", validation: "confirmed" as const }, swings: [{ index: 0, time: t, price: 100, type: "low" as const, label: "HL" as const, confirmedIndex: 2 }] },
    };
    const a = patched({ structure, reference: 100.3, indicators: { ...base.indicators, atr5m: 2 } });
    const c = detectTrendContinuation({ analysis: a, alignment: analyzeTimeframes(a, cfg), liquidity15m: a.layers[1].data.liquidity5m, cfg });
    expect(c?.family).toBe("TREND_CONTINUATION");
    expect(c?.structuralInvalidation?.price).toBe(100);
  });
  it("detects liquidity sweep reversal with sweep-extreme invalidation", () => {
    const bar = base.data.timeframes["5m"].candles.at(-2)!;
    const liq = { ...base.layers[1].data.liquidity5m, sweep: { direction: "bullish" as const, level: bar.low + 0.5, poolSource: "equal-lows" as const, time: bar.time, index: 0, penetration: 0.5, rejectionWickRatio: 0.6, status: "confirmed" as const, method: "" } };
    const layers = [base.layers[0], { ...base.layers[1], data: { ...base.layers[1].data, liquidity5m: liq } }, base.layers[2], base.layers[3]] as MarketAnalysis["layers"];
    const a = patched({ layers });
    const c = detectLiquiditySweep({ analysis: a, alignment: analyzeTimeframes(a, cfg), liquidity15m: liq, cfg });
    expect(c?.side).toBe("bullish");
    expect(c?.structuralInvalidation?.price).toBe(bar.low);
  });
  it("does not use range rotation outside a ranging regime", () => {
    const a = patched({ regime: { ...base.regime, regime: "STRONG UPTREND" } });
    expect(detectRangeRotation({ analysis: a, alignment: analyzeTimeframes(a, cfg), liquidity15m: a.layers[1].data.liquidity5m, cfg })).toBeNull();
    const scan = detectSetups({ analysis: a, alignment: analyzeTimeframes(a, cfg), liquidity15m: a.layers[1].data.liquidity5m, cfg });
    expect(scan.skipped.find((s) => s.family === "RANGE_ROTATION")?.reason).toMatch(/Regime/);
  });
  it("records conflicting timeframes rather than hiding them", () => {
    const a = analyzeTimeframes(base, cfg);
    expect(a.views).toHaveLength(5);
    expect(a.missing).toContain("1h");
  });
});

describe("quality gate", () => {
  it("never approves simulated or historical data and keeps failures explicit", () => {
    const s = setup("bullish", 100, 98);
    const c: EvaluatedCandidate = { setup: s, entry: null, stop: null, targets: null, cost: null, quality: null, rejectedReason: null };
    const q = evaluateGate({ c, analysis: base, alignment: analyzeTimeframes(base, cfg), eventRisk: null, previous: [], cfg, nowMs: 0 });
    expect(q.pass).toBe(false);
    expect(q.checks.find((k) => k.id === "provenance")?.pass).toBe(false);
    expect(q.checks.find((k) => k.id === "entry")?.pass).toBe(false);
    expect(q.score).toBeGreaterThanOrEqual(0);
    expect(q.score).toBeLessThanOrEqual(100);
  });
});

function liveInput(endIndex: number, provenance: EngineInput["provenance"] = "live"): EngineInput {
  const i = buildReplayInput(candles, endIndex, DEFAULT_REPLAY);
  const tfs = Object.fromEntries(Object.entries(i.timeframes).map(([k, v]) => [k, { ...v, provenance }])) as EngineInput["timeframes"];
  return { ...i, provenance, timeframes: tfs };
}

describe("scalper orchestrator", () => {
  it("emits real stages in order and does not create a card when data is insufficient", async () => {
    const seen: ScalperStage[] = [];
    const r = await runScalperScan(liveInput(2999), { requestId: "t1", eventRisk: null, previous: [], onStage: (s) => seen.push(s), yieldFn: async () => {} });
    expect(seen[0]!.id).toBe("init");
    expect(seen[1]!.id).toBe("market-data");
    expect(r.signal).toBeNull();
    expect(r.status).toBe("unavailable");
    expect(seen.every((s) => s.completedAt >= s.startedAt)).toBe(true);
  });
  it("runs the full workflow and returns no false signal on fixture data", async () => {
    const relaxed = resolveScalperConfig({ engine: { requiredTimeframes: ["1m", "5m", "15m"], minBars: { "15m": 90, "1h": 0 }, session: { requireSpotMarketOpen: false } } });
    const r = await runScalperScan(liveInput(2999, "historical"), { requestId: "t2", cfg: relaxed, eventRisk: null, previous: [], yieldFn: async () => {} });
    expect(r.stages.map((s) => s.id)).toEqual(expect.arrayContaining(["layer1", "layer2", "layer3", "layer4", "setups", "gate", "final"]));
    expect(r.signal).toBeNull();
    expect(r.status).toBe("no-qualified-setup");
  });
  it("rescans only on newer bars and stops at the bound", async () => {
    const relaxed = resolveScalperConfig({ engine: { requiredTimeframes: ["1m", "5m", "15m"], minBars: { "15m": 90, "1h": 0 }, session: { requireSpotMarketOpen: false } } });
    let calls = 0;
    const hashes: string[] = [];
    const r = await runScalperScan(liveInput(2990, "historical"), {
      requestId: "t3", cfg: relaxed, eventRisk: null, previous: [], yieldFn: async () => {},
      nextInput: async (h) => { hashes.push(h); calls += 1; return liveInput(2990 + calls, "historical"); },
    });
    expect(calls).toBe(relaxed.scan.maxRescans);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(r.scans).toBe(relaxed.scan.maxRescans + 1);
  });
  it("supports cancellation", async () => {
    const ac = new AbortController();
    const r = await runScalperScan(liveInput(2999), { requestId: "t4", eventRisk: null, previous: [], signal: ac.signal, onStage: () => ac.abort(), yieldFn: async () => {} });
    expect(r.status).toBe("cancelled");
    expect(r.signal).toBeNull();
  });
});
