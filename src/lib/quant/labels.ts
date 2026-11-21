import type { Series } from "../analysis/indicators";

/**
 * Target labels and chronological splits. Future bars are used ONLY to build labels for
 * historical training rows; model inputs at t never see bars after t.
 */

export interface LabelDefinition {
  kind: "direction";
  horizon: number;
  neutralAtr: number;
  description: string;
}

export function labelDefinition(horizon: number, neutralAtr: number): LabelDefinition {
  return { kind: "direction", horizon, neutralAtr, description: `+1 if close_{t+${horizon}} − close_t > ${neutralAtr}×ATR14_t, −1 if < −${neutralAtr}×ATR14_t, else 0 (neutral). Last ${horizon} bars unlabeled.` };
}

/** Directional labels; null where the horizon runs past the data or ATR is unavailable. */
export function directionalLabels(close: number[], atrS: Series, horizon: number, neutralAtr: number): (number | null)[] {
  return close.map((c, t) => {
    const a = atrS[t];
    if (t + horizon >= close.length || a == null) return null;
    const d = close[t + horizon]! - c;
    return d > neutralAtr * a ? 1 : d < -neutralAtr * a ? -1 : 0;
  });
}

/** Forward log return over `horizon` bars (evaluation only). */
export function forwardReturns(close: number[], horizon: number): (number | null)[] {
  return close.map((c, t) => (t + horizon < close.length ? Math.log(close[t + horizon]! / c) : null));
}

export type Range = [number, number];

export interface ChronoSplit {
  train: Range;
  validation: Range;
  test: Range;
  purged: number;
  embargo: number;
  horizon: number;
}

/**
 * Train → validation → test in time order. Each earlier segment ends `horizon` bars early
 * (purge: its labels would overlap the next segment) and the next segment starts `embargo` bars
 * after the boundary. Rows are never shuffled.
 */
export function chronologicalSplit(n: number, fr: { trainFrac: number; valFrac: number }, horizon: number, embargo: number): ChronoSplit {
  const usable = n - horizon;
  const a = Math.floor(usable * fr.trainFrac);
  const b = Math.floor(usable * (fr.trainFrac + fr.valFrac));
  return {
    train: [0, Math.max(0, a - horizon)],
    validation: [a + embargo, Math.max(a + embargo, b - horizon)],
    test: [b + embargo, usable],
    purged: 2 * horizon,
    embargo,
    horizon,
  };
}

export interface Fold {
  index: number;
  train: Range;
  validation: Range;
}

/**
 * Walk-forward folds inside [0, end). Rolling keeps the training window length fixed;
 * expanding grows it from 0. Validation windows are disjoint, ordered and purged/embargoed.
 */
export function walkForwardFolds(end: number, folds: number, mode: "rolling" | "expanding", horizon: number, embargo: number): Fold[] {
  const seg = Math.floor(end / (folds + 1));
  const out: Fold[] = [];
  for (let k = 0; k < folds; k++) {
    const valStart = (k + 1) * seg;
    const valEnd = k === folds - 1 ? end : (k + 2) * seg;
    const trainStart = mode === "rolling" ? k * seg : 0;
    out.push({ index: k, train: [trainStart, Math.max(trainStart, valStart - horizon - embargo)], validation: [valStart, Math.max(valStart, valEnd - horizon)] });
  }
  return out;
}

/** Throws if any training label window [t, t+h] reaches into a later evaluation range. */
export function assertNoOverlap(train: Range, evalRange: Range, horizon: number): void {
  if (train[1] - 1 + horizon >= evalRange[0] && train[0] < evalRange[1] && train[1] > train[0]) {
    throw new Error(`Leakage: training labels up to ${train[1] - 1 + horizon} overlap evaluation starting at ${evalRange[0]}`);
  }
}
