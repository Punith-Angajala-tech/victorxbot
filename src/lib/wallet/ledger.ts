export interface BalanceCalculation {
  previousBalance: number;
  recordedPnl: number;
  newBalance: number;
}

function toCents(value: number): number {
  if (!Number.isFinite(value)) throw new Error("A finite USD amount is required.");
  return Math.round(value * 100);
}

function fromCents(value: number): number {
  return value / 100;
}

export function calculateBalance(previousBalance: number, recordedPnl: number): BalanceCalculation {
  const previousCents = toCents(previousBalance);
  const pnlCents = toCents(recordedPnl);
  return {
    previousBalance: fromCents(previousCents),
    recordedPnl: fromCents(pnlCents),
    newBalance: fromCents(previousCents + pnlCents),
  };
}

export function calculateAmendmentDelta(previousPnl: number, amendedPnl: number): number {
  return fromCents(toCents(amendedPnl) - toCents(previousPnl));
}

export function sumDailyPnl<T extends { created_at: string; recorded_pnl: number }>(
  entries: T[],
  startAtMs: number,
  endAtMs: number,
): number {
  const totalCents = entries.reduce((sum, entry) => {
    const at = Date.parse(entry.created_at);
    if (!Number.isFinite(at) || at < startAtMs || at >= endAtMs) return sum;
    return sum + toCents(entry.recorded_pnl);
  }, 0);
  return fromCents(totalCents);
}