import type { FeatureSet, RegimeCode } from "./features";

/**
 * StrategyResearchEngine — seven research hypotheses expressed as explicit, parameterised
 * entry rules on causal features. A historical signal count is not evidence that a rule works.
 */

export type StrategyFamily = "trend" | "mean-reversion" | "breakout" | "momentum" | "liquidity" | "volatility" | "session";

export interface StrategyDefinition {
  id: string;
  family: StrategyFamily;
  name: string;
  hypothesis: string;
  requiredFeatures: string[];
  entry: string;
  exit: string;
  invalidation: string;
  regimes: RegimeCode[] | "any";
  timeframes: string[];
  requiredData: string;
  limitations: string[];
  /** Numeric parameters (perturbed during robustness testing). */
  params: Record<string, number>;
  /** Exit model: stop/target in ATR multiples, maximum holding bars. */
  exits: { stopAtr: number; targetAtr: number; maxHold: number };
  signal: (f: (id: string) => number | null, p: Record<string, number>) => -1 | 0 | 1;
}

const sgn = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0) as -1 | 0 | 1;

export const STRATEGIES: StrategyDefinition[] = [
  {
    id: "trend-ema-adx",
    family: "trend",
    name: "EMA trend + ADX pullback",
    hypothesis: "In an ADX-confirmed trend, pullbacks toward EMA21 resolve in the trend direction more often than not.",
    requiredFeatures: ["ema_cross", "ema_slope", "adx", "ema21_dist", "trend_persist"],
    entry: "EMA9/21 aligned with EMA21 slope, ADX ≥ adxMin, trend persistence ≥ persistMin, price within pullbackAtr of EMA21",
    exit: "Target targetAtr×ATR, time exit after maxHold bars",
    invalidation: "Stop stopAtr×ATR beyond entry",
    regimes: ["STRONG UPTREND", "WEAK UPTREND", "STRONG DOWNTREND", "WEAK DOWNTREND"],
    timeframes: ["5m", "15m", "1h"],
    requiredData: "Completed OHLC bars",
    limitations: ["Lags at trend reversals", "ADX is slow to fall after trends end"],
    params: { adxMin: 0.22, persistMin: 0.55, pullbackAtr: 0.8 },
    exits: { stopAtr: 1.5, targetAtr: 2.5, maxHold: 24 },
    signal: (f, p) => {
      const cross = f("ema_cross");
      const slope = f("ema_slope");
      const adxV = f("adx");
      const dist = f("ema21_dist");
      const per = f("trend_persist");
      if (cross == null || slope == null || adxV == null || dist == null || per == null) return 0;
      if (adxV < p["adxMin"]! || per < p["persistMin"]! || Math.abs(dist) > p["pullbackAtr"]!) return 0;
      return cross > 0 && slope > 0 ? 1 : cross < 0 && slope < 0 ? -1 : 0;
    },
  },
  {
    id: "meanrev-vwap-rsi",
    family: "mean-reversion",
    name: "VWAP deviation + RSI extreme",
    hypothesis: "When price is stretched far from VWAP with an RSI extreme in a non-trending market, it tends to revert toward VWAP.",
    requiredFeatures: ["vwap_dist", "rsi_14", "adx", "vol_pctile"],
    entry: "|VWAP distance| ≥ devAtr, RSI beyond rsiExt (opposite side), ADX < adxMax, volatility percentile < volMax",
    exit: "Target targetAtr×ATR toward VWAP, time exit",
    invalidation: "Stop stopAtr×ATR further from VWAP",
    regimes: ["RANGING", "TRANSITIONAL", "LOW VOLATILITY"],
    timeframes: ["5m", "15m"],
    requiredData: "Completed OHLCV bars (volume for VWAP)",
    limitations: ["Fails in strong trends", "PAXG volume is single-venue"],
    params: { devAtr: 1.5, rsiExt: 0.3, adxMax: 0.25, volMax: 0.85 },
    exits: { stopAtr: 1.25, targetAtr: 1.25, maxHold: 18 },
    signal: (f, p) => {
      const d = f("vwap_dist");
      const r = f("rsi_14");
      const a = f("adx");
      const v = f("vol_pctile");
      if (d == null || r == null || a == null || v == null) return 0;
      if (a >= p["adxMax"]! || v >= p["volMax"]!) return 0;
      if (d <= -p["devAtr"]! && r <= p["rsiExt"]!) return 1;
      if (d >= p["devAtr"]! && r >= 1 - p["rsiExt"]!) return -1;
      return 0;
    },
  },
  {
    id: "breakout-compression",
    family: "breakout",
    name: "Compression breakout",
    hypothesis: "After volatility contracts, a bar closing beyond the recent range with expanding range continues in the breakout direction.",
    requiredFeatures: ["vol_contraction", "range_atr", "swing_high_dist", "swing_low_dist", "vol_pctile"],
    entry: "Volatility percentile ≤ compMax, bar range ≥ expandAtr×ATR, close beyond the last swing high/low",
    exit: "Target targetAtr×ATR, time exit",
    invalidation: "Stop stopAtr×ATR back inside the range",
    regimes: ["LOW VOLATILITY", "RANGING", "TRANSITIONAL"],
    timeframes: ["5m", "15m", "1h"],
    requiredData: "Completed OHLC bars",
    limitations: ["False breakouts are common in thin sessions"],
    params: { compMax: 0.35, expandAtr: 1.3 },
    exits: { stopAtr: 1, targetAtr: 2, maxHold: 24 },
    signal: (f, p) => {
      const vp = f("vol_pctile");
      const ra = f("range_atr");
      const hi = f("swing_high_dist");
      const lo = f("swing_low_dist");
      if (vp == null || ra == null || hi == null || lo == null) return 0;
      if (vp > p["compMax"]! || ra < p["expandAtr"]!) return 0;
      return hi > 0 ? 1 : lo < 0 ? -1 : 0;
    },
  },
  {
    id: "momentum-rsi-macd",
    family: "momentum",
    name: "RSI + MACD momentum",
    hypothesis: "Accelerating momentum confirmed by RSI and MACD in the same direction persists over the next bars.",
    requiredFeatures: ["rsi_14", "macd_hist", "mom_accel", "di_diff"],
    entry: "RSI beyond 50±rsiBand, MACD histogram same sign beyond histMin, momentum accelerating, DI agrees",
    exit: "Target targetAtr×ATR, time exit",
    invalidation: "Stop stopAtr×ATR",
    regimes: "any",
    timeframes: ["5m", "15m"],
    requiredData: "Completed OHLC bars",
    limitations: ["Enters late in extended moves"],
    params: { rsiBand: 0.08, histMin: 0.05 },
    exits: { stopAtr: 1.25, targetAtr: 2, maxHold: 18 },
    signal: (f, p) => {
      const r = f("rsi_14");
      const h = f("macd_hist");
      const a = f("mom_accel");
      const di = f("di_diff");
      if (r == null || h == null || a == null || di == null) return 0;
      if (r >= 0.5 + p["rsiBand"]! && h >= p["histMin"]! && a > 0 && di > 0) return 1;
      if (r <= 0.5 - p["rsiBand"]! && h <= -p["histMin"]! && a < 0 && di < 0) return -1;
      return 0;
    },
  },
  {
    id: "liquidity-sweep",
    family: "liquidity",
    name: "Sweep + rejection + structure",
    hypothesis: "A liquidity sweep with rejection that is followed by supportive structure reverses in the sweep direction.",
    requiredFeatures: ["sweep_recent", "struct_trend", "lower_wick", "upper_wick", "fvg_size"],
    entry: "Sweep within 5 bars, rejection wick ≥ wickMin on the bar, structural trend not opposing",
    exit: "Target targetAtr×ATR, time exit",
    invalidation: "Stop stopAtr×ATR beyond the swept extreme",
    regimes: "any",
    timeframes: ["1m", "5m", "15m"],
    requiredData: "Completed OHLC bars",
    limitations: ["Swing definitions are fractal-based and causal, so sweeps are detected late"],
    params: { wickMin: 0.3 },
    exits: { stopAtr: 1, targetAtr: 2, maxHold: 18 },
    signal: (f, p) => {
      const s = f("sweep_recent");
      const st = f("struct_trend");
      const lw = f("lower_wick");
      const uw = f("upper_wick");
      if (s == null || st == null || lw == null || uw == null || s === 0) return 0;
      if (s > 0 && st >= 0 && lw >= p["wickMin"]!) return 1;
      if (s < 0 && st <= 0 && uw >= p["wickMin"]!) return -1;
      return 0;
    },
  },
  {
    id: "volatility-expansion",
    family: "volatility",
    name: "Volatility expansion follow-through",
    hypothesis: "The first bar of a volatility expansion out of low volatility sets direction for the next bars.",
    requiredFeatures: ["vol_expansion", "vol_pctile", "body_pct", "range_atr"],
    entry: "Short-term volatility ≥ (1 + expMin)× long-term, bar range ≥ rangeAtr×ATR, trade in the bar's body direction",
    exit: "Target targetAtr×ATR, time exit",
    invalidation: "Stop stopAtr×ATR",
    regimes: ["LOW VOLATILITY", "TRANSITIONAL", "RANGING"],
    timeframes: ["5m", "15m"],
    requiredData: "Completed OHLC bars",
    limitations: ["News spikes can reverse immediately"],
    params: { expMin: 0.5, rangeAtr: 1.5 },
    exits: { stopAtr: 1.25, targetAtr: 2, maxHold: 12 },
    signal: (f, p) => {
      const e = f("vol_expansion");
      const b = f("body_pct");
      const ra = f("range_atr");
      if (e == null || b == null || ra == null) return 0;
      return e >= p["expMin"]! && ra >= p["rangeAtr"]! ? sgn(b) : 0;
    },
  },
  {
    id: "session-primary",
    family: "session",
    name: "19:00–22:00 IST session momentum",
    hypothesis: "Inside the 19:00–22:00 IST window (London/New York overlap), short-term momentum aligned with EMA state persists.",
    requiredFeatures: ["sess_primary", "roc_10", "ema_cross", "atr_pct"],
    entry: "Inside the primary window, |ROC10| ≥ rocMin, EMA 9/21 state agrees",
    exit: "Target targetAtr×ATR, time exit",
    invalidation: "Stop stopAtr×ATR",
    regimes: "any",
    timeframes: ["5m", "15m"],
    requiredData: "Completed OHLC bars with UTC timestamps",
    limitations: ["Few sessions per dataset — sample sizes are small"],
    params: { rocMin: 0.001 },
    exits: { stopAtr: 1.25, targetAtr: 2, maxHold: 18 },
    signal: (f, p) => {
      const s = f("sess_primary");
      const r = f("roc_10");
      const x = f("ema_cross");
      if (s !== 1 || r == null || x == null) return 0;
      if (Math.abs(r) < p["rocMin"]!) return 0;
      return sgn(r) === x ? sgn(r) : 0;
    },
  },
];

export function strategyById(id: string): StrategyDefinition {
  const s = STRATEGIES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown strategy ${id}`);
  return s;
}

/** Signal series for a strategy over the feature set (−1/0/+1, null where features are missing). */
export function strategySignals(fs: FeatureSet, s: StrategyDefinition, params: Record<string, number> = s.params): (-1 | 0 | 1)[] {
  const n = fs.context.close.length;
  const out: (-1 | 0 | 1)[] = new Array(n).fill(0);
  for (let t = 0; t < n; t++) {
    const get = (id: string) => fs.columns[id]?.[t] ?? null;
    out[t] = s.signal(get, params);
  }
  return out;
}
