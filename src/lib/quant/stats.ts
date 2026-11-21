import { chi2Sf, kurtosis, mean, median, normalCdf, ols, paired, pearson, quantile, skewness, spearman, std, variance, covariance, wilson } from "./math";

/**
 * StatisticalResearchService — descriptive statistics and hypothesis tests. Every test states
 * its null hypothesis, sample size and how to read the result. Correlation is never causation.
 */

export interface Descriptive {
  n: number;
  mean: number | null;
  median: number | null;
  variance: number | null;
  std: number | null;
  skewness: number | null;
  /** Excess kurtosis (normal = 0). */
  kurtosis: number | null;
  min: number | null;
  max: number | null;
  q05: number | null;
  q95: number | null;
  /** 95% CI for the mean (normal approximation). */
  meanCI95: [number, number] | null;
}

export function describe(xs: number[]): Descriptive {
  const n = xs.length;
  const m = mean(xs);
  const s = std(xs);
  return {
    n,
    mean: m,
    median: median(xs),
    variance: variance(xs),
    std: s,
    skewness: skewness(xs),
    kurtosis: kurtosis(xs),
    min: n ? Math.min(...xs) : null,
    max: n ? Math.max(...xs) : null,
    q05: quantile(xs, 0.05),
    q95: quantile(xs, 0.95),
    meanCI95: m !== null && s !== null && n > 1 ? [m - (1.96 * s) / Math.sqrt(n), m + (1.96 * s) / Math.sqrt(n)] : null,
  };
}

export interface TestResult {
  name: string;
  nullHypothesis: string;
  statistic: number | null;
  pValue: number | null;
  /** Significance level the decision is made at. */
  alpha: number;
  rejectNull: boolean | null;
  n: number;
  /** Minimum sample size for the test to be meaningful. */
  minN: number;
  sufficientSample: boolean;
  interpretation: string;
  criticalValues?: Record<string, number>;
  detail?: string;
}

const insufficient = (name: string, h0: string, n: number, minN: number, alpha = 0.05): TestResult => ({
  name,
  nullHypothesis: h0,
  statistic: null,
  pValue: null,
  alpha,
  rejectNull: null,
  n,
  minN,
  sufficientSample: false,
  interpretation: `Insufficient sample: ${n} observations, need ${minN}.`,
});

/** Sample autocorrelation at lags 1..maxLag. */
export function autocorrelation(xs: number[], maxLag: number): number[] {
  const n = xs.length;
  const m = mean(xs) ?? 0;
  let denom = 0;
  for (const x of xs) denom += (x - m) ** 2;
  const out: number[] = [];
  for (let k = 1; k <= maxLag; k++) {
    let num = 0;
    for (let t = k; t < n; t++) num += (xs[t]! - m) * (xs[t - k]! - m);
    out.push(denom === 0 ? 0 : num / denom);
  }
  return out;
}

/** Partial autocorrelation via the Durbin–Levinson recursion. */
export function partialAutocorrelation(xs: number[], maxLag: number): number[] {
  const r = autocorrelation(xs, maxLag);
  const pacf: number[] = [];
  let phiPrev: number[] = [];
  for (let k = 1; k <= maxLag; k++) {
    let num = r[k - 1]!;
    let den = 1;
    for (let j = 1; j < k; j++) {
      num -= phiPrev[j - 1]! * r[k - j - 1]!;
      den -= phiPrev[j - 1]! * r[j - 1]!;
    }
    const phiKK = den === 0 ? 0 : num / den;
    const phi = new Array<number>(k);
    for (let j = 1; j < k; j++) phi[j - 1] = phiPrev[j - 1]! - phiKK * phiPrev[k - j - 1]!;
    phi[k - 1] = phiKK;
    pacf.push(phiKK);
    phiPrev = phi;
  }
  return pacf;
}

/** Ljung–Box Q test for autocorrelation up to `lags`. */
export function ljungBox(xs: number[], lags = 10, alpha = 0.05): TestResult {
  const h0 = `No autocorrelation up to lag ${lags} (the series is white noise).`;
  const n = xs.length;
  const minN = Math.max(30, 3 * lags);
  if (n < minN) return insufficient("Ljung–Box", h0, n, minN, alpha);
  const r = autocorrelation(xs, lags);
  let q = 0;
  for (let k = 1; k <= lags; k++) q += r[k - 1]! ** 2 / (n - k);
  q *= n * (n + 2);
  const p = chi2Sf(q, lags);
  return {
    name: "Ljung–Box",
    nullHypothesis: h0,
    statistic: q,
    pValue: p,
    alpha,
    rejectNull: p < alpha,
    n,
    minN,
    sufficientSample: true,
    interpretation: p < alpha ? `p = ${p.toFixed(4)} < ${alpha}: autocorrelation detected — values are not independent.` : `p = ${p.toFixed(4)} ≥ ${alpha}: no evidence of autocorrelation at these lags.`,
  };
}

/** Jarque–Bera normality test (asymptotic χ² with 2 df). */
export function jarqueBera(xs: number[], alpha = 0.05): TestResult {
  const h0 = "The sample is drawn from a normal distribution (skewness 0, excess kurtosis 0).";
  const n = xs.length;
  if (n < 30) return insufficient("Jarque–Bera", h0, n, 30, alpha);
  const s = skewness(xs) ?? 0;
  const k = kurtosis(xs) ?? 0;
  const jb = (n / 6) * (s * s + (k * k) / 4);
  const p = chi2Sf(jb, 2);
  return {
    name: "Jarque–Bera",
    nullHypothesis: h0,
    statistic: jb,
    pValue: p,
    alpha,
    rejectNull: p < alpha,
    n,
    minN: 30,
    sufficientSample: true,
    interpretation: p < alpha ? `Non-normal (skew ${s.toFixed(2)}, excess kurtosis ${k.toFixed(2)}) — fat tails or asymmetry; normal-based risk measures understate extremes.` : "No evidence against normality.",
    detail: `skew ${s.toFixed(3)}, excess kurtosis ${k.toFixed(3)}`,
  };
}

/** MacKinnon (1994/2010) approximate p-value for the ADF τ statistic, constant-only case. */
export function adfPValue(tau: number): number {
  const tauMax = 2.74;
  const tauMin = -18.83;
  const tauStar = -1.61;
  if (tau > tauMax) return 1;
  if (tau < tauMin) return 0;
  const z = tau <= tauStar ? 2.1659 + 1.4412 * tau + 0.038269 * tau * tau : 1.7339 + 0.93202 * tau - 0.12745 * tau * tau - 0.010368 * tau ** 3;
  return normalCdf(z);
}

/** Augmented Dickey–Fuller test with constant: Δy_t = α + γ y_{t−1} + Σ β_i Δy_{t−i} + ε. */
export function adfTest(ys: number[], lags?: number, alpha = 0.05): TestResult {
  const h0 = "The series has a unit root (non-stationary).";
  const n = ys.length;
  const p = lags ?? Math.min(12, Math.floor(12 * (n / 100) ** 0.25));
  const minN = Math.max(50, 4 * (p + 2));
  if (n < minN) return insufficient("Augmented Dickey–Fuller", h0, n, minN, alpha);
  const dy = ys.slice(1).map((y, i) => y - ys[i]!);
  const X: number[][] = [];
  const Y: number[] = [];
  for (let t = p; t < dy.length; t++) {
    const row = [1, ys[t]!];
    for (let i = 1; i <= p; i++) row.push(dy[t - i]!);
    X.push(row);
    Y.push(dy[t]!);
  }
  const fit = ols(X, Y);
  if (!fit || !Number.isFinite(fit.se[1]!) || fit.se[1] === 0) return { ...insufficient("Augmented Dickey–Fuller", h0, n, minN, alpha), interpretation: "Regression singular — cannot compute the test." };
  const tau = fit.beta[1]! / fit.se[1]!;
  const pv = adfPValue(tau);
  return {
    name: "Augmented Dickey–Fuller",
    nullHypothesis: h0,
    statistic: tau,
    pValue: pv,
    alpha,
    rejectNull: pv < alpha,
    n,
    minN,
    sufficientSample: true,
    criticalValues: { "1%": -3.43, "5%": -2.86, "10%": -2.57 },
    interpretation: pv < alpha ? `τ = ${tau.toFixed(3)}, p = ${pv.toFixed(4)}: unit root rejected — consistent with stationarity.` : `τ = ${tau.toFixed(3)}, p = ${pv.toFixed(4)}: cannot reject a unit root — treat as non-stationary.`,
    detail: `${p} lagged differences, constant term`,
  };
}

/** KPSS level-stationarity test with Bartlett-kernel long-run variance. */
export function kpssTest(ys: number[], alpha = 0.05): TestResult {
  const h0 = "The series is level-stationary.";
  const n = ys.length;
  if (n < 50) return insufficient("KPSS", h0, n, 50, alpha);
  const m = mean(ys)!;
  const e = ys.map((y) => y - m);
  let s = 0;
  let eta = 0;
  for (const x of e) {
    s += x;
    eta += s * s;
  }
  eta /= n * n;
  const lags = Math.floor(4 * (n / 100) ** 0.25);
  let lrv = e.reduce((a, x) => a + x * x, 0) / n;
  for (let k = 1; k <= lags; k++) {
    let g = 0;
    for (let t = k; t < n; t++) g += e[t]! * e[t - k]!;
    lrv += 2 * (1 - k / (lags + 1)) * (g / n);
  }
  const stat = lrv > 0 ? eta / lrv : NaN;
  // Kwiatkowski et al. (1992) critical values; p-value interpolated and clipped to [0.01, 0.10].
  const cv: [number, number][] = [
    [0.347, 0.1],
    [0.463, 0.05],
    [0.574, 0.025],
    [0.739, 0.01],
  ];
  let pv: number;
  if (!Number.isFinite(stat)) pv = NaN;
  else if (stat <= cv[0]![0]) pv = 0.1;
  else if (stat >= cv[3]![0]) pv = 0.01;
  else {
    let i = 0;
    while (stat > cv[i + 1]![0]) i++;
    const [x0, p0] = cv[i]!;
    const [x1, p1] = cv[i + 1]!;
    pv = p0 + ((stat - x0) / (x1 - x0)) * (p1 - p0);
  }
  return {
    name: "KPSS",
    nullHypothesis: h0,
    statistic: stat,
    pValue: pv,
    alpha,
    rejectNull: Number.isFinite(pv) ? pv < alpha : null,
    n,
    minN: 50,
    sufficientSample: true,
    criticalValues: { "10%": 0.347, "5%": 0.463, "2.5%": 0.574, "1%": 0.739 },
    interpretation: pv < alpha ? `Statistic ${stat.toFixed(3)} > 5% critical 0.463: stationarity rejected.` : `Statistic ${stat.toFixed(3)}: no evidence against stationarity (p-value is bounded to 0.01–0.10 by the table).`,
    detail: `${lags} Bartlett lags`,
  };
}

/** Volatility clustering: Ljung–Box on squared demeaned returns (ARCH effect). */
export function volatilityClustering(returns: number[], lags = 10): TestResult {
  const m = mean(returns) ?? 0;
  const r = ljungBox(
    returns.map((x) => (x - m) ** 2),
    lags,
  );
  return {
    ...r,
    name: "Volatility clustering (Ljung–Box on r²)",
    nullHypothesis: `Squared returns are uncorrelated up to lag ${lags} (no volatility clustering).`,
    interpretation: r.pValue === null ? r.interpretation : r.rejectNull ? `p = ${r.pValue.toFixed(4)}: large moves cluster in time — volatility is persistent.` : `p = ${r.pValue.toFixed(4)}: no evidence of volatility clustering.`,
  };
}

/** Outliers by robust z-score |x − median| / (1.4826 · MAD) > threshold. */
export function outliers(xs: number[], threshold = 4): { indices: number[]; mad: number | null; threshold: number } {
  const med = median(xs);
  if (med === null) return { indices: [], mad: null, threshold };
  const mad = median(xs.map((x) => Math.abs(x - med)))!;
  if (mad === 0) return { indices: [], mad, threshold };
  const indices: number[] = [];
  xs.forEach((x, i) => {
    if (Math.abs(x - med) / (1.4826 * mad) > threshold) indices.push(i);
  });
  return { indices, mad, threshold };
}

export interface Histogram {
  edges: number[];
  counts: number[];
  n: number;
}

export function histogram(xs: number[], bins = 30, clip: [number, number] | null = null): Histogram {
  if (!xs.length) return { edges: [], counts: [], n: 0 };
  const lo = clip ? clip[0] : Math.min(...xs);
  const hi = clip ? clip[1] : Math.max(...xs);
  const w = (hi - lo) / bins || 1;
  const counts = new Array<number>(bins).fill(0);
  for (const x of xs) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / w)));
    counts[b]!++;
  }
  return { edges: Array.from({ length: bins + 1 }, (_, i) => lo + i * w), counts, n: xs.length };
}

/** Rolling Pearson correlation over a trailing window. */
export function rollingCorrelation(a: (number | null)[], b: (number | null)[], window: number): (number | null)[] {
  return a.map((_, i) => {
    if (i + 1 < window) return null;
    const [x, y] = paired(a.slice(i + 1 - window, i + 1), b.slice(i + 1 - window, i + 1));
    return x.length >= Math.floor(window * 0.8) ? pearson(x, y) : null;
  });
}

export interface ConditionalProbability {
  condition: string;
  event: string;
  nCondition: number;
  nEvent: number;
  probability: number | null;
  ci95: [number, number] | null;
  baseRate: number | null;
  sufficientSample: boolean;
}

/** P(event | condition) with a Wilson interval, alongside the unconditional base rate. */
export function conditionalProbability(cond: (boolean | null)[], event: (boolean | null)[], labels: { condition: string; event: string }, minN = 30): ConditionalProbability {
  let nc = 0;
  let ne = 0;
  let nAll = 0;
  let eAll = 0;
  for (let i = 0; i < cond.length; i++) {
    const c = cond[i];
    const e = event[i];
    if (e === null || e === undefined) continue;
    nAll++;
    if (e) eAll++;
    if (c) {
      nc++;
      if (e) ne++;
    }
  }
  return { ...labels, nCondition: nc, nEvent: ne, probability: nc ? ne / nc : null, ci95: wilson(ne, nc), baseRate: nAll ? eAll / nAll : null, sufficientSample: nc >= minN };
}

export interface CorrelationMatrix {
  ids: string[];
  pearson: (number | null)[][];
  spearman: (number | null)[][];
  n: number[][];
  note: string;
}

export function correlationMatrix(columns: Record<string, (number | null)[]>): CorrelationMatrix {
  const ids = Object.keys(columns);
  const P = ids.map(() => ids.map(() => null as number | null));
  const S = ids.map(() => ids.map(() => null as number | null));
  const N = ids.map(() => ids.map(() => 0));
  for (let i = 0; i < ids.length; i++) {
    for (let j = i; j < ids.length; j++) {
      const [x, y] = paired(columns[ids[i]!]!, columns[ids[j]!]!);
      const p = pearson(x, y);
      const s = spearman(x, y);
      P[i]![j] = P[j]![i] = p;
      S[i]![j] = S[j]![i] = s;
      N[i]![j] = N[j]![i] = x.length;
    }
  }
  return { ids, pearson: P, spearman: S, n: N, note: "Correlation measures co-movement only; it does not establish that one variable causes the other." };
}

export { covariance };
