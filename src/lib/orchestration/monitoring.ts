import type { MonitorDecision, MonitorReading, SignalMonitorTarget } from "./types";

const WATCHED_STATUSES = new Set(["ACTIVE", "UPDATED"]);

function isValidPrice(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}

export function marketStructureSignature(value: unknown): string | null {
  if (value === null || Array.isArray(value) || typeof value !== "object") return null;
  const structure = value as Record<string, unknown>;
  const frames = ["1m", "5m", "15m", "1h", "4h"];
  return JSON.stringify(frames.map((timeframe) => {
    const frameValue = structure[timeframe];
    if (frameValue === null || Array.isArray(frameValue) || typeof frameValue !== "object") return [timeframe, "unavailable"];
    const frame = frameValue as Record<string, unknown>;
    const eventValue = frame["lastEvent"];
    const event = eventValue !== null && !Array.isArray(eventValue) && typeof eventValue === "object" ? eventValue as Record<string, unknown> : null;
    return [
      timeframe,
      frame["available"] === true,
      typeof frame["trend"] === "string" ? frame["trend"] : "unknown",
      typeof event?.["type"] === "string" ? event["type"] : null,
      typeof event?.["direction"] === "string" ? event["direction"] : null,
      typeof event?.["time"] === "number" ? event["time"] : null,
    ];
  }));
}

export function evaluateSignalMonitor(signal: SignalMonitorTarget, reading: MonitorReading): MonitorDecision {
  if (signal.status === "INVALIDATED" || signal.status === "EXPIRED" || signal.status === "REJECTED" || signal.status === "CANCELLED" || signal.status === "INSUFFICIENT EVIDENCE") {
    return { state: "unavailable", nextStatus: null, condition: null, reason: "This signal is no longer active." };
  }
  if (signal.expiresAt !== null && reading.nowMs >= signal.expiresAt) {
    return { state: "available", nextStatus: "EXPIRED", condition: "expiry", reason: "The configured analysis session has ended." };
  }
  if (!WATCHED_STATUSES.has(signal.status)) {
    return { state: "unavailable", nextStatus: null, condition: null, reason: "Signal monitoring starts after analytical review." };
  }
  const age = reading.lastDataAtMs === null ? Number.POSITIVE_INFINITY : Math.max(0, reading.nowMs - reading.lastDataAtMs);
  if (!reading.connected || age > reading.maxAgeMs) {
    return {
      state: reading.connected ? "degraded" : "unavailable",
      nextStatus: null,
      condition: null,
      reason: reading.connected ? "Market data is stale; price conditions were not evaluated." : "Market feed is disconnected; monitoring is unavailable.",
    };
  }
  if (!isValidPrice(reading.referencePrice)) {
    return { state: "unavailable", nextStatus: null, condition: null, reason: "A valid reference price is unavailable." };
  }

  const price = reading.referencePrice;
  const invalidated = signal.invalidationLevel !== null && (signal.direction === "LONG" ? price <= signal.invalidationLevel : price >= signal.invalidationLevel);
  if (invalidated) return { state: "available", nextStatus: "INVALIDATED", condition: "invalidation_level", reason: "The validated invalidation level was crossed." };

  if (signal.targets.some((target) => (signal.direction === "LONG" ? price >= target : price <= target))) {
    return { state: "available", nextStatus: "UPDATED", condition: "target_interaction", reason: "A reference target level was reached; this is not an order execution." };
  }
  if (signal.entryZone && price >= signal.entryZone.low && price <= signal.entryZone.high) {
    return { state: "available", nextStatus: "UPDATED", condition: "entry_zone_interaction", reason: "Price entered the analytical reference zone; no position is opened." };
  }
  if (reading.regime !== null && reading.regime !== signal.marketRegime) {
    return { state: "available", nextStatus: "UPDATED", condition: "market_regime_change", reason: `Market regime changed from ${signal.marketRegime} to ${reading.regime}.` };
  }
  if (signal.marketStructure !== null && reading.marketStructure !== null && reading.marketStructure !== signal.marketStructure) {
    return { state: "available", nextStatus: "UPDATED", condition: "market_structure_change", reason: "Validated multi-timeframe market structure changed." };
  }
  if (signal.eventRisk !== null && reading.eventRisk !== null && reading.eventRisk !== signal.eventRisk) {
    return { state: "available", nextStatus: "UPDATED", condition: "event_risk_change", reason: `Economic event risk changed from ${signal.eventRisk} to ${reading.eventRisk}.` };
  }
  if (reading.volatility !== null && signal.volatility !== null && reading.volatility !== signal.volatility) {
    return { state: "available", nextStatus: "UPDATED", condition: "volatility_change", reason: `Volatility changed from ${signal.volatility} to ${reading.volatility}.` };
  }
  return { state: "available", nextStatus: null, condition: null, reason: "Fresh market data is available; no monitored level has changed." };
}