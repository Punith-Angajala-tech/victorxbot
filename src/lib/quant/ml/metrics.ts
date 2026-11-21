/** Binary classification metrics. "Probability" here is the model's output, not a win rate. */

export interface ClassificationMetrics {
  n: number;
  positives: number;
  accuracy: number | null;
  balancedAccuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  logLoss: number | null;
  brier: number | null;
  auc: number | null;
  /** Accuracy of always predicting the training majority class on the same rows. */
  baselineAccuracy: number | null;
  liftOverBaseline: number | null;
  confusion: { tp: number; fp: number; tn: number; fn: number };
  calibration: { bin: string; predicted: number; observed: number; n: number }[];
}

export function auc(y: number[], p: number[]): number | null {
  const pos = y.filter((v) => v === 1).length;
  const neg = y.length - pos;
  if (!pos || !neg) return null;
  const idx = p.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  let rankSum = 0;
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (y[idx[k]![1]] === 1) rankSum += r;
    i = j + 1;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function classificationMetrics(y: number[], p: number[], trainMajority: 0 | 1, threshold = 0.5): ClassificationMetrics {
  const n = y.length;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let ll = 0;
  let br = 0;
  for (let i = 0; i < n; i++) {
    const pred = p[i]! >= threshold ? 1 : 0;
    if (pred === 1 && y[i] === 1) tp++;
    else if (pred === 1) fp++;
    else if (y[i] === 0) tn++;
    else fn++;
    const q = Math.min(1 - 1e-12, Math.max(1e-12, p[i]!));
    ll -= y[i] === 1 ? Math.log(q) : Math.log(1 - q);
    br += (p[i]! - y[i]!) ** 2;
  }
  const positives = tp + fn;
  const acc = n ? (tp + tn) / n : null;
  const tpr = tp + fn ? tp / (tp + fn) : null;
  const tnr = tn + fp ? tn / (tn + fp) : null;
  const precision = tp + fp ? tp / (tp + fp) : null;
  const baseline = n ? (trainMajority === 1 ? positives : n - positives) / n : null;
  const bins = [0, 0.2, 0.4, 0.6, 0.8, 1.0001];
  const calibration = bins.slice(0, -1).map((lo, b) => {
    const hi = bins[b + 1]!;
    const rows = p.map((v, i) => [v, y[i]!] as const).filter(([v]) => v >= lo && v < hi);
    return { bin: `${lo.toFixed(1)}–${Math.min(1, hi).toFixed(1)}`, predicted: rows.length ? rows.reduce((s, r) => s + r[0], 0) / rows.length : NaN, observed: rows.length ? rows.reduce((s, r) => s + r[1], 0) / rows.length : NaN, n: rows.length };
  });
  return {
    n,
    positives,
    accuracy: acc,
    balancedAccuracy: tpr !== null && tnr !== null ? (tpr + tnr) / 2 : null,
    precision,
    recall: tpr,
    f1: precision !== null && tpr !== null && precision + tpr > 0 ? (2 * precision * tpr) / (precision + tpr) : null,
    logLoss: n ? ll / n : null,
    brier: n ? br / n : null,
    auc: auc(y, p),
    baselineAccuracy: baseline,
    liftOverBaseline: acc !== null && baseline !== null ? acc - baseline : null,
    confusion: { tp, fp, tn, fn },
    calibration,
  };
}
