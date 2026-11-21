import { describe, expect, it } from "vitest";
import type { EngineInput, Timeframe, TimeframeInput } from "../engine/types";
import { buildMarketSnapshotKey, buildSignalDedupeKey, type SignalDedupeInput } from "../orchestration/deduplication";
import { canTransitionSignalStatus, createLifecycleTransition, isRecommendationConsistent } from "../orchestration/lifecycle";
import { evaluateSignalMonitor, marketStructureSignature } from "../orchestration/monitoring";
import { feedAlertTransition } from "../orchestration/notifications";
import { runSignalPipeline } from "../orchestration/pipeline";
import { DEFAULT_SCHEDULER_SETTINGS, evaluateSchedule, getSessionWindow, isCooldownBlocking } from "../orchestration/scheduler";
import type { SignalMonitorTarget } from "../orchestration/types";

const utc = (value: string) => Date.parse(value);

describe("configured session scheduling", () => {
  it("uses the configured 7 PM IST start and exclusive 10 PM IST end", () => {
    const start = getSessionWindow(utc("2026-11-21T13:30:00Z"), DEFAULT_SCHEDULER_SETTINGS);
    const end = getSessionWindow(utc("2026-11-21T16:30:00Z"), DEFAULT_SCHEDULER_SETTINGS);
    expect(start.active).toBe(true);
    expect(start.startAt).toBe(utc("2026-11-21T13:30:00Z"));
    expect(start.endAt).toBe(utc("2026-11-21T16:30:00Z"));
    expect(end.active).toBe(false);
    expect(end.startAt).toBe(utc("2026-11-22T13:30:00Z"));
  });

  it("does not start overlapping scans and waits for a new completed bar", () => {
    const nowMs = utc("2026-11-21T14:00:00Z");
    const base = {
      nowMs,
      settings: DEFAULT_SCHEDULER_SETTINGS,
      lastAnalysisAt: nowMs - 600_000,
      lastSnapshotKey: "bar-1",
      currentSnapshotKey: "bar-2",
      feedReady: true,
      running: false,
      eventRisk: "NORMAL" as const,
    };
    expect(evaluateSchedule({ ...base, running: true }).status).toBe("paused");
    expect(evaluateSchedule({ ...base, currentSnapshotKey: "bar-1" }).shouldRun).toBe(false);
    expect(evaluateSchedule(base).shouldRun).toBe(true);
  });

  it("records missed intervals and allows a critical invalidation through cooldown", () => {
    const nowMs = utc("2026-11-21T14:00:00Z");
    const decision = evaluateSchedule({
      nowMs,
      settings: DEFAULT_SCHEDULER_SETTINGS,
      lastAnalysisAt: nowMs - 1_320_000,
      lastSnapshotKey: "old",
      currentSnapshotKey: "new",
      feedReady: true,
      running: false,
      eventRisk: "NORMAL",
    });
    expect(decision.shouldRun).toBe(true);
    expect(decision.missedIntervals).toBeGreaterThan(0);
    expect(isCooldownBlocking({ nowMs, lastAnalysisAt: nowMs - 60_000, cooldownSeconds: 300, criticalInvalidation: false })).toBe(true);
    expect(isCooldownBlocking({ nowMs, lastAnalysisAt: nowMs - 60_000, cooldownSeconds: 300, criticalInvalidation: true })).toBe(false);
  });
});

describe("signal identity and lifecycle", () => {
  const dedupeInput = (): SignalDedupeInput => ({
    instrument: "PAXG/USDT",
    direction: "LONG",
    configHash: "config-a",
    sessionKey: "2026-11-21",
    timeframes: {
      "1m": { last: 60, lastClose: 100 },
      "5m": { last: 60, lastClose: 100 },
      "15m": { last: 0, lastClose: 100 },
      "1h": { last: 0, lastClose: 100 },
      "4h": { last: 0, lastClose: 100 },
    },
  });

  it("deduplicates an unchanged bar set but allows materially changed bars", () => {
    const original = dedupeInput();
    expect(buildSignalDedupeKey(original)).toBe(buildSignalDedupeKey(dedupeInput()));
    expect(buildMarketSnapshotKey(original)).toBe(buildMarketSnapshotKey(dedupeInput()));
    const changed = dedupeInput();
    changed.timeframes["1m"] = { last: 120, lastClose: 101 };
    expect(buildSignalDedupeKey(original)).not.toBe(buildSignalDedupeKey(changed));
  });

  it("allows valid lifecycle moves and rejects terminal-state revival", () => {
    expect(canTransitionSignalStatus("DETECTED", "UNDER_VALIDATION")).toBe(true);
    expect(canTransitionSignalStatus("UNDER_VALIDATION", "CONDITIONALLY_APPROVED")).toBe(true);
    expect(canTransitionSignalStatus("ACTIVE", "INVALIDATED")).toBe(true);
    expect(canTransitionSignalStatus("INVALIDATED", "ACTIVE")).toBe(false);
    expect(() => createLifecycleTransition({ previousStatus: "EXPIRED", newStatus: "ACTIVE", occurredAt: 10, reason: "test", triggeringEvent: "test" })).toThrow(/Illegal signal lifecycle transition/);
  });

  it("allows analytical approval only when the engine and independent audit both pass", () => {
    const approved = {
      direction: "LONG" as const,
      recommendation: "APPROVED_FOR_ANALYTICAL_DISPLAY" as const,
      engineValidation: "VALIDATED",
      reportStatus: "VALIDATED",
      qualityStatus: "APPROVED_FOR_ANALYTICAL_DISPLAY",
      criticalFailure: false,
    };
    expect(isRecommendationConsistent(approved)).toBe(true);
    expect(isRecommendationConsistent({ ...approved, qualityStatus: "CONDITIONALLY_APPROVED" })).toBe(false);
    expect(isRecommendationConsistent({ ...approved, criticalFailure: true })).toBe(false);
    expect(isRecommendationConsistent({ ...approved, direction: "NO TRADE" })).toBe(false);
  });
});

describe("active signal monitoring", () => {
  const signal: SignalMonitorTarget = {
    id: "signal-1",
    direction: "LONG",
    status: "ACTIVE",
    expiresAt: null,
    invalidationLevel: 98,
    targets: [104],
    entryZone: { low: 99, high: 101 },
    marketRegime: "RANGE",
    volatility: "NORMAL",
    marketStructure: "structure-a",
    eventRisk: "NORMAL",
  };

  it("never invalidates against stale or disconnected prices", () => {
    const decision = evaluateSignalMonitor(signal, {
      nowMs: 1_000_000,
      referencePrice: 97,
      lastDataAtMs: 900_000,
      connected: false,
      maxAgeMs: 5_000,
      regime: "RANGE",
      volatility: "NORMAL",
      marketStructure: "structure-a",
      eventRisk: "NORMAL",
    });
    expect(decision.state).toBe("unavailable");
    expect(decision.nextStatus).toBeNull();
  });

  it("records target interaction, invalidation, and expiry from fresh data or time", () => {
    const reading = { nowMs: 1_000_000, lastDataAtMs: 999_000, connected: true, maxAgeMs: 5_000, regime: "RANGE", volatility: "NORMAL", marketStructure: "structure-a", eventRisk: "NORMAL" };
    expect(evaluateSignalMonitor(signal, { ...reading, referencePrice: 104 }).condition).toBe("target_interaction");
    expect(evaluateSignalMonitor(signal, { ...reading, referencePrice: 97 }).nextStatus).toBe("INVALIDATED");
    expect(evaluateSignalMonitor(signal, { ...reading, referencePrice: 102, marketStructure: "structure-b" }).condition).toBe("market_structure_change");
    expect(evaluateSignalMonitor(signal, { ...reading, referencePrice: 102, eventRisk: "HIGH" }).condition).toBe("event_risk_change");
    expect(evaluateSignalMonitor({ ...signal, expiresAt: 999_999 }, { ...reading, referencePrice: null }).nextStatus).toBe("EXPIRED");
    expect(evaluateSignalMonitor({ ...signal, expiresAt: 999_999 }, { ...reading, connected: false, lastDataAtMs: null, referencePrice: null }).nextStatus).toBe("EXPIRED");
  });

  it("records changes in event risk and market structure as updates, not invalidations", () => {
    const reading = { nowMs: 1_000_000, lastDataAtMs: 999_000, connected: true, maxAgeMs: 5_000, regime: "RANGE", volatility: "NORMAL", marketStructure: "structure-b", eventRisk: "HIGH", referencePrice: 102 };
    expect(evaluateSignalMonitor(signal, reading).nextStatus).toBe("UPDATED");
    expect(evaluateSignalMonitor(signal, reading).condition).toBe("market_structure_change");
    expect(evaluateSignalMonitor({ ...signal, marketStructure: "structure-b" }, reading).condition).toBe("event_risk_change");
  });
});

describe("market-structure signatures", () => {
  it("ignore changing measurement metadata while preserving confirmed structural events", () => {
    const first = { "1m": { available: true, trend: "bullish", lastEvent: { type: "BOS", direction: "bullish", time: 10, price: 100 } } };
    const sameStructure = { "1m": { available: true, trend: "bullish", lastEvent: { type: "BOS", direction: "bullish", time: 10, price: 101 } } };
    const changedStructure = { "1m": { available: true, trend: "bearish", lastEvent: { type: "CHoCH", direction: "bearish", time: 11, price: 99 } } };
    expect(marketStructureSignature(first)).toBe(marketStructureSignature(sameStructure));
    expect(marketStructureSignature(first)).not.toBe(marketStructureSignature(changedStructure));
  });
});

describe("feed notification transitions", () => {
  it("alerts only after an established feed disconnects or recovers", () => {
    expect(feedAlertTransition(null, false)).toBeNull();
    expect(feedAlertTransition({ healthy: false, everHealthy: false }, true)).toBeNull();
    expect(feedAlertTransition({ healthy: true, everHealthy: true }, false)).toBe("disconnected");
    expect(feedAlertTransition({ healthy: false, everHealthy: true }, true)).toBe("recovered");
  });
});

describe("pipeline failure handling", () => {
  it("stops after the market-data gate when fresh connected data is unavailable", () => {
    const timeframe = (value: Timeframe): TimeframeInput => ({ timeframe: value, candles: [], provenance: "sample", source: "test fixture", fetchedAt: null, error: null });
    const timeframes: Record<Timeframe, TimeframeInput> = {
      "1m": timeframe("1m"),
      "5m": timeframe("5m"),
      "15m": timeframe("15m"),
      "1h": timeframe("1h"),
      "4h": timeframe("4h"),
    };
    const engineInput: EngineInput = {
      instrument: "XAUUSD",
      dataInstrument: "PAXG/USDT",
      nowMs: utc("2026-11-21T14:00:00Z"),
      timeframes,
      ticks: [],
      lastTick: null,
      lastTickAt: null,
      feedConnected: false,
      provenance: "sample",
      source: "clearly labeled test fixture",
    };
    let clock = engineInput.nowMs;
    const result = runSignalPipeline({ engineInput, sessionKey: "2026-11-21", previous: [], eventRisk: null, researchEvidence: null, now: () => clock++ });
    expect(result.status).toBe("paused");
    expect(result.signal).toBeNull();
    expect(result.retryEligible).toBe(true);
    expect(result.stages[0]?.status).toBe("failed");
    expect(result.stages.slice(1).every((stage) => stage.status === "skipped")).toBe(true);
  });
});