import { describe, expect, it } from "vitest";
import { evaluateHealth, type HealthInput } from "../health";

const MIN = 60_000;
const base: HealthInput = {
  nowMs: 1_000_000_000,
  cooldownMs: 5 * MIN,
  lastAnalysisAt: null,
  lastAnalysisComplete: true,
  dataAgeMs: 500,
  maxDataAgeMs: 5000,
  msToHighImpactEvent: 2 * 60 * MIN,
  newsBufferMs: 30 * MIN,
  volatility: "normal",
};

describe("signal health timer", () => {
  it("is ready when every check passes", () => {
    expect(evaluateHealth(base).ready).toBe(true);
  });

  it("blocks during cooldown and reports the remaining time", () => {
    const h = evaluateHealth({ ...base, lastAnalysisAt: base.nowMs - 2 * MIN });
    expect(h.ready).toBe(false);
    expect(h.cooldownRemainingMs).toBe(3 * MIN);
  });

  it("an elapsed cooldown alone is not enough: stale data still blocks", () => {
    const h = evaluateHealth({ ...base, lastAnalysisAt: base.nowMs - 10 * MIN, dataAgeMs: 9000 });
    expect(h.checks.find((c) => c.id === "cooldown")?.ok).toBe(true);
    expect(h.ready).toBe(false);
  });

  it("blocks when a high-impact event is within the news buffer", () => {
    expect(evaluateHealth({ ...base, msToHighImpactEvent: 10 * MIN }).ready).toBe(false);
  });

  it("blocks in extreme volatility", () => {
    expect(evaluateHealth({ ...base, volatility: "extreme" }).ready).toBe(false);
  });
});
