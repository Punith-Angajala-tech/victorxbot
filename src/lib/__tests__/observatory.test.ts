import { describe, expect, it } from "vitest";
import { ARCHITECTURE, deriveStageViews, latestRecordedRun, pathwayActive, type LiveInputs } from "@/lib/observatory/architecture";
import { buildTickerItems } from "@/lib/observatory/ticker";
import { projectionEvidence } from "@/lib/observatory/projection";
import { createAppEvent } from "@/lib/events/bus";

const idle: LiveInputs = { feedPhase: null, feedLastUpdate: null, feedSimulated: false, barsReady: false, analysis: null, research: { entries: 0, activeValidated: false, evidenceStatus: null } };

describe("Observatory architecture", () => {
  it("has exactly the ten documented stages in order", () => {
    expect(ARCHITECTURE.map((s) => s.number)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"]);
  });

  it("shows nothing as running or completed before any service produced output", () => {
    const views = deriveStageViews(idle, null);
    for (const s of ARCHITECTURE) expect(["WAITING", "UNAVAILABLE"]).toContain(views[s.id].state);
    expect(pathwayActive(views.s01, views.s02)).toBe(false);
  });

  it("marks a stale feed as FAILED, not running", () => {
    const views = deriveStageViews({ ...idle, feedPhase: "stale", feedLastUpdate: 1 }, null);
    expect(views.s01.state).toBe("FAILED");
  });

  it("takes later-stage states only from recorded orchestration events", () => {
    const start = createAppEvent({ key: "signal.run:1", type: "signal.run.started", category: "signal", source: "SignalOrchestrator", title: "x", state: "started" }, 1_000);
    const stage = createAppEvent({ key: "signal.run:1", type: "signal.stage.signal-decision", category: "signal", source: "SignalOrchestrator", title: "Decision", state: "completed", description: "NO TRADE" }, 1_100);
    const fail = createAppEvent({ key: "signal.run:1", type: "signal.stage.audit-history", category: "signal", source: "SignalOrchestrator", title: "Audit", state: "failed", description: "save failed" }, 1_200);
    const run = latestRecordedRun([fail, stage, start]);
    const views = deriveStageViews(idle, run);
    expect(views.s09.state).toBe("COMPLETED");
    expect(views.s10.state).toBe("FAILED");
    expect(views.s07.state).toBe("WAITING");
  });
});

describe("Market ribbon", () => {
  it("labels simulated prices and never marks a stale tick as live", () => {
    const base = { now: 100_000, maxLiveAgeMs: 5_000, usd: null, yields: null };
    const sim = buildTickerItems({ ...base, feed: { instrument: "PAXG/USDT", price: 2000, lastUpdateMs: 99_000, simulated: true, source: "sim", oldest: null } });
    expect(sim[0]?.status).toBe("unavailable");
    const stale = buildTickerItems({ ...base, feed: { instrument: "PAXG/USDT", price: 2000, lastUpdateMs: 80_000, simulated: false, source: "binance", oldest: null } });
    expect(stale[0]?.status).toBe("stale");
  });

  it("omits instruments with no provider data instead of inventing them", () => {
    expect(buildTickerItems({ now: 1, maxLiveAgeMs: 5_000, feed: null, usd: null, yields: null })).toEqual([]);
  });
});

describe("Projection evidence", () => {
  it("shows INSUFFICIENT without an active validated model", () => {
    expect(projectionEvidence(null, null).status).toBe("INSUFFICIENT");
  });
});
