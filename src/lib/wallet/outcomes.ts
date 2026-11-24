export type SignalSelection = "TAKEN" | "SKIPPED" | null;
export type SignalOutcome = "WIN" | "LOSS" | "BREAKEVEN" | "UNRESOLVED";
export type HitAnswer = "yes" | "no" | "";

export function recordedHitValue(answer: HitAnswer): boolean | null {
  return answer === "yes" ? true : answer === "no" ? false : null;
}

export interface OutcomeDraft {
  selection: SignalSelection;
  outcome: SignalOutcome;
  amountUsd: number;
  tp1Hit: boolean | null;
  tp2Hit: boolean | null;
  slHit: boolean | null;
  notes: string | null;
}

export function signedSimulatedPnl(draft: OutcomeDraft): number {
  if (draft.selection !== "TAKEN") {
    throw new Error("Only a signal marked TAKEN can have an outcome.");
  }
  if (!Number.isFinite(draft.amountUsd) || draft.amountUsd < 0) {
    throw new Error("Enter a valid non-negative simulated amount.");
  }
  if (draft.notes !== null && draft.notes.length > 1000) {
    throw new Error("Notes must be 1,000 characters or fewer.");
  }

  const cents = Math.round(draft.amountUsd * 100);
  if (draft.outcome === "WIN") {
    if (cents <= 0 || draft.tp1Hit === null || draft.tp2Hit === null) {
      throw new Error("A win needs a positive amount and explicit TP1 and TP2 answers.");
    }
    return cents / 100;
  }
  if (draft.outcome === "LOSS") {
    if (cents <= 0 || draft.slHit === null) {
      throw new Error("A loss needs a positive amount and an explicit stop-loss answer.");
    }
    return -cents / 100;
  }
  if (cents !== 0) {
    throw new Error("Breakeven and unresolved outcomes must have zero simulated P/L.");
  }
  return 0;
}

export function outcomeChangesWallet(outcome: SignalOutcome): boolean {
  return outcome !== "UNRESOLVED";
}