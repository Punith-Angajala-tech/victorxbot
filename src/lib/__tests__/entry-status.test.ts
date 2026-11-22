import { describe, expect, it } from "vitest";
import { buildStartupChecks } from "../entry/system-status";

describe("cinematic startup status", () => {
  it("labels the live feed as a PAXG proxy and leaves unverified Natasha unavailable", () => {
    const checks = buildStartupChecks({
      coreReady: true,
      feedState: "connected-live",
      economicState: "ready",
      analysisState: "ready",
      validationState: "ready",
      natashaVerified: false,
    });

    expect(checks).toContainEqual({
      id: "market",
      label: "Market data",
      state: "ready",
      detail: "Live Binance PAXG/USDT connected — gold-token proxy, not spot XAUUSD.",
    });
    expect(checks).toContainEqual({
      id: "natasha",
      label: "Natasha AI",
      state: "unverified",
      detail: "Availability is unverified until a real assistant response succeeds.",
    });
  });

  it("keeps disconnected, simulated, and insufficient-data states honest", () => {
    const checks = buildStartupChecks({
      coreReady: true,
      feedState: "disconnected",
      economicState: "unavailable",
      analysisState: "insufficient-data",
      validationState: "degraded",
      natashaVerified: false,
    });

    expect(checks.find((check) => check.id === "market")?.state).toBe("unavailable");
    expect(checks.find((check) => check.id === "analysis")?.state).toBe("degraded");
    expect(checks.find((check) => check.id === "validation")?.state).toBe("degraded");
    expect(
      buildStartupChecks({
        coreReady: true,
        feedState: "connected-simulated",
        economicState: "pending",
        analysisState: "pending",
        validationState: "pending",
        natashaVerified: false,
      }).find((check) => check.id === "market")?.state,
    ).toBe("degraded");
  });
});
