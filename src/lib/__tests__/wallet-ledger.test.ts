import { describe, expect, it } from "vitest";
import { calculateAmendmentDelta, calculateBalance, sumDailyPnl } from "../wallet/ledger";
import { outcomeChangesWallet, recordedHitValue, signedSimulatedPnl } from "../wallet/outcomes";

describe("simulated wallet ledger", () => {
  it("calculates a new balance as the previous balance plus recorded simulated P/L", () => {
    expect(calculateBalance(1000, 85.5)).toEqual({
      previousBalance: 1000,
      recordedPnl: 85.5,
      newBalance: 1085.5,
    });
  });

  it("stores a loss as a negative ledger amount and breakeven as zero", () => {
    expect(signedSimulatedPnl({ selection: "TAKEN", outcome: "LOSS", amountUsd: 25, tp1Hit: null, tp2Hit: null, slHit: false, notes: null })).toBe(-25);
    expect(signedSimulatedPnl({ selection: "TAKEN", outcome: "BREAKEVEN", amountUsd: 0, tp1Hit: null, tp2Hit: null, slHit: null, notes: null })).toBe(0);
  });

  it("does not change the wallet for unresolved outcomes or skipped signals", () => {
    expect(outcomeChangesWallet("UNRESOLVED")).toBe(false);
    expect(() => signedSimulatedPnl({ selection: "SKIPPED", outcome: "WIN", amountUsd: 50, tp1Hit: true, tp2Hit: false, slHit: null, notes: null })).toThrow(/TAKEN/);
  });

  it("requires explicit target answers for wins and an explicit stop answer for losses", () => {
    expect(() => signedSimulatedPnl({ selection: "TAKEN", outcome: "WIN", amountUsd: 50, tp1Hit: null, tp2Hit: true, slHit: null, notes: null })).toThrow(/TP1 and TP2/);
    expect(() => signedSimulatedPnl({ selection: "TAKEN", outcome: "LOSS", amountUsd: 25, tp1Hit: null, tp2Hit: null, slHit: null, notes: null })).toThrow(/stop-loss/);
  });

  it("keeps unanswered target and stop details unknown instead of recording no", () => {
    expect(recordedHitValue("")).toBeNull();
    expect(recordedHitValue("no")).toBe(false);
    expect(recordedHitValue("yes")).toBe(true);
  });

  it("uses only the adjustment between an original result and its amendment", () => {
    expect(calculateAmendmentDelta(40, 55.25)).toBe(15.25);
    expect(calculateAmendmentDelta(-20, -30)).toBe(-10);
  });

  it("sums ledger changes only inside the requested day window", () => {
    const entries = [
      { created_at: "2026-01-01T06:00:00.000Z", recorded_pnl: 12.5 },
      { created_at: "2026-01-02T06:00:00.000Z", recorded_pnl: -3 },
    ];
    expect(sumDailyPnl(entries, Date.parse("2026-01-02T00:00:00.000Z"), Date.parse("2026-01-03T00:00:00.000Z"))).toBe(-3);
  });
});