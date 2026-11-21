import { adx, atr, bollinger, efficiencyRatio, ema, macd, rsi, type Series } from "../analysis/indicators";
import { DEFAULT_CONFIG } from "../engine/config";
import { classifySessions, localHour } from "../engine/SessionFilterService";
import type { Tick } from "../market/types";
import type { QuantDataset } from "./datasets";
import { hashString, median, percentileRank } from "./math";

/**
 * QuantFeatureEngineeringService. Every feature value at bar t is computed only from bars ≤ t
 * (causal); missing values are null, never filled. Definitions are versioned and hashed into a schema.
 */

export const FEATURE_VERSION = "1.0.0";

export type FeatureGroup = "price" | "volatility" | "trend" | "momentum" | "structure" | "session" | "tick";

export interface FeatureDefinition {
  id: string;
  group: FeatureGroup;
  label: string;
  description: string;
  /** Bars needed before the first non-null value. */
  warmup: number;
  normalization: "none" | "atr" | "price-pct" | "rank" | "bounded" | "binary" | "cyclic";
  version: string;
}

const D = (id: string, group: FeatureGroup, label: string, description: string, warmup: number, normalization: FeatureDefinition["normalization"]): FeatureDefinition => ({ id, group, label, description, warmup, normalization, version: FEATURE_VERSION });

export const FEATURE_DEFINITIONS: FeatureDefinition[] = [
  D("ret_1", "price", "Return", "(close_t / close_{t−1}) − 1", 1, "price-pct"),
  D("logret_1", "price", "Log return", "ln(close_t / close_{t−1})", 1, "price-pct"),
  D("body_pct", "price", "Candle body %", "(close − open) / open", 0, "price-pct"),
  D("upper_wick", "price", "Upper-wick ratio", "(high − max(open, close)) / (high − low)", 0, "bounded"),
  D("lower_wick", "price", "Lower-wick ratio", "(min(open, close) − low) / (high − low)", 0, "bounded"),
  D("hl_range", "price", "High–low range", "(high − low) / close", 0, "price-pct"),
  D("range_20", "price", "Rolling range (20)", "(max high − min low over 20 bars) / close", 19, "price-pct"),
  D("vwap_dist", "price", "Distance from VWAP", "(close − rolling 24-bar VWAP) / ATR14", 23, "atr"),
  D("ema21_dist", "price", "Distance from EMA21", "(close − EMA21) / ATR14", 41, "atr"),
  D("price_accel", "price", "Price acceleration", "ret_t − ret_{t−1}", 2, "price-pct"),
  D("atr_pct", "volatility", "ATR %", "ATR14 / close", 13, "price-pct"),
  D("std_20", "volatility", "Rolling std (20)", "Sample std of log returns over 20 bars", 20, "price-pct"),
  D("realized_vol", "volatility", "Realized volatility (20)", "√Σ logret² over 20 bars", 20, "price-pct"),
  D("vol_pctile", "volatility", "Volatility percentile", "Rank of std_20 within the trailing 100 values", 119, "rank"),
  D("vol_expansion", "volatility", "Volatility expansion", "max(0, std_5 / std_20 − 1)", 20, "none"),
  D("vol_contraction", "volatility", "Volatility contraction", "max(0, 1 − std_5 / std_20)", 20, "bounded"),
  D("range_atr", "volatility", "Range / ATR", "(high − low) / ATR14", 13, "atr"),
  D("ema_slope", "trend", "EMA21 slope", "(EMA21_t − EMA21_{t−5}) / ATR14", 46, "atr"),
  D("ema_cross", "trend", "EMA 9/21 state", "+1 if EMA9 > EMA21, −1 if below", 41, "binary"),
  D("ema50_dist", "trend", "Distance from EMA50", "(close − EMA50) / ATR14", 99, "atr"),
  D("adx", "trend", "ADX 14", "Wilder ADX", 41, "bounded"),
  D("di_diff", "trend", "Directional movement", "(+DI − −DI) / 100", 28, "bounded"),
  D("trend_persist", "trend", "Trend persistence", "Share of the last 20 returns with the sign of the 20-bar return", 20, "bounded"),
  D("rsi_14", "momentum", "RSI 14", "Wilder RSI / 100", 42, "bounded"),
  D("macd_hist", "momentum", "MACD histogram", "MACD(12,26,9) histogram / ATR14", 61, "atr"),
  D("roc_10", "momentum", "Rate of change (10)", "close_t / close_{t−10} − 1", 10, "price-pct"),
  D("mom_accel", "momentum", "Momentum acceleration", "roc_5,t − roc_5,t−5", 10, "price-pct"),
  D("mom_pctile", "momentum", "Momentum percentile", "Rank of roc_10 within the trailing 100 values", 110, "rank"),
  D("swing_high_dist", "structure", "Swing-high distance", "(close − last confirmed swing high) / ATR14", 20, "atr"),
  D("swing_low_dist", "structure", "Swing-low distance", "(close − last confirmed swing low) / ATR14", 20, "atr"),
  D("bos_recent", "structure", "BOS (last 10 bars)", "+1 bullish / −1 bearish break of structure within 10 bars", 20, "binary"),
  D("choch_recent", "structure", "CHoCH (last 10 bars)", "+1 / −1 change of character within 10 bars", 20, "binary"),
  D("fvg_size", "structure", "Open FVG size", "Signed size of the latest unmitigated fair value gap / ATR14", 20, "atr"),
  D("sweep_recent", "structure", "Liquidity sweep (last 5 bars)", "+1 sell-side / −1 buy-side sweep-and-rejection within 5 bars", 20, "binary"),
  D("struct_trend", "structure", "Structural trend", "+1 after the latest bullish break, −1 after bearish, 0 none", 20, "binary"),
  D("sess_asian", "session", "Asian session", "1 inside Tokyo 09:00–18:00 local", 0, "binary"),
  D("sess_london", "session", "London session", "1 inside London 08:00–17:00 local", 0, "binary"),
  D("sess_ny", "session", "New York session", "1 inside New York 08:00–17:00 local", 0, "binary"),
  D("sess_overlap", "session", "Session overlap", "1 when two or more sessions are open", 0, "binary"),
  D("sess_primary", "session", "19:00–22:00 IST window", "1 inside the primary research window", 0, "binary"),
  D("tod_sin", "session", "Time of day (sin)", "sin(2π · UTC hour / 24)", 0, "cyclic"),
  D("tod_cos", "session", "Time of day (cos)", "cos(2π · UTC hour / 24)", 0, "cyclic"),
  D("dow", "session", "Day of week", "UTC weekday 0 (Sun) – 6 (Sat) / 6", 0, "bounded"),
  D("tick_velocity", "tick", "Tick velocity", "Price-changing ticks per second over the bar", 0, "none"),
  D("tick_imbalance", "tick", "Tick imbalance", "(up − down) / (up + down) over the bar", 0, "bounded"),
  D("tick_activity", "tick", "Tick activity", "Ticks in the bar / median ticks per bar", 0, "none"),
  D("tick_accel", "tick", "Short-term acceleration", "Mid change over the bar's last half minus its first half, / ATR14", 13, "atr"),
];

/** Hash of the selected features with their definition versions — changes whenever a definition changes. */
export function currentSchemaHash(features: string[]): string {
  return hashString(JSON.stringify(features.map((f) => [f, FEATURE_DEFINITIONS.find((d) => d.id === f)?.version ?? "missing"])));
}

export type RegimeCode = "STRONG UPTREND" | "WEAK UPTREND" | "STRONG DOWNTREND" | "WEAK DOWNTREND" | "RANGING" | "HIGH VOLATILITY" | "LOW VOLATILITY" | "TRANSITIONAL" | "UNKNOWN";

export interface FeatureSet {
  datasetId: string;
  version: string;
  schemaHash: string;
  computedAt: number;
  source: string;
  definitions: FeatureDefinition[];
  columns: Record<string, (number | null)[]>;
  available: string[];
  unavailable: { id: string; reason: string }[];
  missing: Record<string, number>;
  /** Context series used by research modules (not model inputs). */
  context: { atr: Series; close: number[]; regime: RegimeCode[]; session: string[]; time: number[] };
}

function rollingStd(xs: (number | null)[], w: number, i: number): number | null {
  if (i + 1 < w) return null;
  let s = 0;
  let s2 = 0;
  for (let k = i - w + 1; k <= i; k++) {
    const v = xs[k];
    if (v == null) return null;
    s += v;
    s2 += v * v;
  }
  const m = s / w;
  return Math.sqrt(Math.max(0, (s2 - w * m * m) / (w - 1)));
}

/** Bar-level regime proxy using the same thresholds as MarketRegimeService (ADX 20/25, ATR ratio 0.6/1.8, efficiency 0.3). */
export function regimeSeries(close: number[], atrS: Series, adxS: Series, pdi: Series, mdi: Series, e21: Series, e50: Series, structTrend: (number | null)[]): RegimeCode[] {
  return close.map((c, i) => {
    const a = adxS[i];
    const at = atrS[i];
    const f = e21[i];
    const s = e50[i];
    if (a == null || at == null || f == null || s == null || pdi[i] == null || mdi[i] == null || i < 100) return "UNKNOWN";
    const win = atrS.slice(i - 99, i + 1).filter((v): v is number => v != null);
    const med = median(win);
    const ratio = med ? at / med : null;
    if (ratio === null) return "UNKNOWN";
    if (ratio >= 1.8) return "HIGH VOLATILITY";
    if (ratio <= 0.6) return "LOW VOLATILITY";
    const er = efficiencyRatio(close.slice(Math.max(0, i - 20), i + 1), 20);
    const up = c > f && f > s && pdi[i]! > mdi[i]!;
    const down = c < f && f < s && mdi[i]! > pdi[i]!;
    const st = structTrend[i] ?? 0;
    if (up) return a >= 25 && st > 0 ? "STRONG UPTREND" : a >= 20 ? "WEAK UPTREND" : "TRANSITIONAL";
    if (down) return a >= 25 && st < 0 ? "STRONG DOWNTREND" : a >= 20 ? "WEAK DOWNTREND" : "TRANSITIONAL";
    if (a < 20 && er !== null && er < 0.3) return "RANGING";
    return "TRANSITIONAL";
  });
}

interface CausalSwing {
  index: number;
  price: number;
  type: "high" | "low";
  broken: boolean;
}

/** Causal market-structure features: each value uses only swings confirmed by bar t (index + lookback ≤ t). */
export function structureFeatures(ds: QuantDataset, atrS: Series, lookback = 2, minAtr = 0.6) {
  const c = ds.candles;
  const n = c.length;
  const out = { swing_high_dist: [] as (number | null)[], swing_low_dist: [] as (number | null)[], bos_recent: [] as (number | null)[], choch_recent: [] as (number | null)[], fvg_size: [] as (number | null)[], sweep_recent: [] as (number | null)[], struct_trend: [] as (number | null)[] };
  const swings: CausalSwing[] = [];
  let lastHigh: CausalSwing | null = null;
  let lastLow: CausalSwing | null = null;
  let trend = 0;
  let lastBos: { t: number; dir: number } | null = null;
  let lastChoch: { t: number; dir: number } | null = null;
  let lastSweep: { t: number; dir: number } | null = null;
  const fvgs: { top: number; bottom: number; dir: number; open: boolean }[] = [];
  for (let t = 0; t < n; t++) {
    const a = atrS[t];
    const bar = c[t]!;
    const i = t - lookback;
    if (i >= lookback && a != null) {
      const ci = c[i]!;
      let hi = true;
      let lo = true;
      for (let k = 1; k <= lookback; k++) {
        if (!(ci.high > c[i - k]!.high && ci.high >= c[i + k]!.high)) hi = false;
        if (!(ci.low < c[i - k]!.low && ci.low <= c[i + k]!.low)) lo = false;
      }
      for (const [is, type, price] of [
        [hi, "high", ci.high],
        [lo, "low", ci.low],
      ] as const) {
        if (!is) continue;
        const prev = swings.at(-1);
        const s: CausalSwing = { index: i, price, type, broken: false };
        if (prev && prev.type === type) {
          if ((type === "high" && price > prev.price) || (type === "low" && price < prev.price)) swings[swings.length - 1] = s;
          else continue;
        } else if (prev && Math.abs(price - prev.price) < minAtr * a) continue;
        else swings.push(s);
        if (type === "high") lastHigh = s;
        else lastLow = s;
      }
    }
    // Close-based breaks of the latest confirmed swing.
    if (lastHigh && !lastHigh.broken && t > lastHigh.index + lookback && bar.close > lastHigh.price) {
      if (trend < 0) lastChoch = { t, dir: 1 };
      else lastBos = { t, dir: 1 };
      trend = 1;
      lastHigh.broken = true;
    }
    if (lastLow && !lastLow.broken && t > lastLow.index + lookback && bar.close < lastLow.price) {
      if (trend > 0) lastChoch = { t, dir: -1 };
      else lastBos = { t, dir: -1 };
      trend = -1;
      lastLow.broken = true;
    }
    // Sweep-and-rejection against the latest confirmed swing.
    const range = bar.high - bar.low;
    if (range > 0 && lastLow && bar.low < lastLow.price && bar.close > lastLow.price && (Math.min(bar.open, bar.close) - bar.low) / range >= 0.4) lastSweep = { t, dir: 1 };
    if (range > 0 && lastHigh && bar.high > lastHigh.price && bar.close < lastHigh.price && (bar.high - Math.max(bar.open, bar.close)) / range >= 0.4) lastSweep = { t, dir: -1 };
    // FVGs formed at t, mitigation updated with bar t.
    for (const g of fvgs) if (g.open && (g.dir > 0 ? bar.low <= g.bottom : bar.high >= g.top)) g.open = false;
    if (t >= 2 && a != null) {
      const p = c[t - 2]!;
      if (p.high < bar.low && bar.low - p.high >= 0.1 * a) fvgs.push({ bottom: p.high, top: bar.low, dir: 1, open: true });
      else if (p.low > bar.high && p.low - bar.high >= 0.1 * a) fvgs.push({ bottom: bar.high, top: p.low, dir: -1, open: true });
    }
    const ready = a != null && t >= 20;
    const openG = [...fvgs].reverse().find((g) => g.open);
    out.swing_high_dist.push(ready && lastHigh ? (bar.close - lastHigh.price) / a! : null);
    out.swing_low_dist.push(ready && lastLow ? (bar.close - lastLow.price) / a! : null);
    out.bos_recent.push(ready ? (lastBos && t - lastBos.t < 10 ? lastBos.dir : 0) : null);
    out.choch_recent.push(ready ? (lastChoch && t - lastChoch.t < 10 ? lastChoch.dir : 0) : null);
    out.fvg_size.push(ready ? (openG ? (openG.dir * (openG.top - openG.bottom)) / a! : 0) : null);
    out.sweep_recent.push(ready ? (lastSweep && t - lastSweep.t < 5 ? lastSweep.dir : 0) : null);
    out.struct_trend.push(ready ? trend : null);
  }
  return out;
}

/** Ticks bucketed by bar; returns null columns when no tick data overlaps the dataset. */
function tickFeatures(ds: QuantDataset, ticks: Tick[] | undefined, atrS: Series, interval: number) {
  const n = ds.candles.length;
  if (!ticks || ticks.length < 10) return null;
  const buckets = new Map<number, Tick[]>();
  for (const t of ticks) {
    const b = Math.floor(t.time / 1000 / interval) * interval;
    let arr = buckets.get(b);
    if (!arr) buckets.set(b, (arr = []));
    arr.push(t);
  }
  const covered = ds.candles.filter((c) => buckets.has(c.time)).length;
  if (covered < Math.max(20, n * 0.5)) return null;
  const counts = ds.candles.map((c) => buckets.get(c.time)?.length ?? 0);
  const medCount = median(counts.filter((x) => x > 0)) ?? 1;
  const vel: (number | null)[] = [];
  const imb: (number | null)[] = [];
  const act: (number | null)[] = [];
  const acc: (number | null)[] = [];
  ds.candles.forEach((c, i) => {
    const ts = buckets.get(c.time);
    if (!ts || ts.length < 2) {
      vel.push(null);
      imb.push(null);
      act.push(null);
      acc.push(null);
      return;
    }
    let up = 0;
    let down = 0;
    for (let k = 1; k < ts.length; k++) {
      const d = (ts[k]!.bid + ts[k]!.ask) / 2 - (ts[k - 1]!.bid + ts[k - 1]!.ask) / 2;
      if (d > 0) up++;
      else if (d < 0) down++;
    }
    vel.push((up + down) / interval);
    imb.push(up + down === 0 ? 0 : (up - down) / (up + down));
    act.push(ts.length / medCount);
    const midT = (c.time + interval / 2) * 1000;
    const first = ts.filter((t) => t.time < midT);
    const second = ts.filter((t) => t.time >= midT);
    const m = (t: Tick) => (t.bid + t.ask) / 2;
    const a = atrS[i];
    acc.push(first.length > 1 && second.length > 1 && a ? (m(second.at(-1)!) - m(second[0]!) - (m(first.at(-1)!) - m(first[0]!))) / a : null);
  });
  return { tick_velocity: vel, tick_imbalance: imb, tick_activity: act, tick_accel: acc };
}

export function computeFeatures(ds: QuantDataset, opts: { ticks?: Tick[]; nowMs?: number } = {}): FeatureSet {
  const c = ds.candles;
  const n = c.length;
  const close = c.map((x) => x.close);
  const interval = c.length > 1 ? c[1]!.time - c[0]!.time : 60;
  const atrS = atr(c, 14);
  const e9 = ema(close, 9);
  const e21 = ema(close, 21);
  const e50 = ema(close, 50);
  const dmi = adx(c, 14);
  const r14 = rsi(close, 14);
  const m = macd(close);
  const lr: (number | null)[] = close.map((x, i) => (i ? Math.log(x / close[i - 1]!) : null));
  const ret: (number | null)[] = close.map((x, i) => (i ? x / close[i - 1]! - 1 : null));
  const roc = (k: number, i: number) => (i >= k ? close[i]! / close[i - k]! - 1 : null);
  const col: Record<string, (number | null)[]> = {};
  const set = (id: string, f: (i: number) => number | null) => {
    col[id] = Array.from({ length: n }, (_, i) => {
      const v = f(i);
      return v === null || !Number.isFinite(v) ? null : v;
    });
  };
  const A = (i: number) => atrS[i] ?? null;

  set("ret_1", (i) => ret[i] ?? null);
  set("logret_1", (i) => lr[i] ?? null);
  set("body_pct", (i) => (c[i]!.close - c[i]!.open) / c[i]!.open);
  set("upper_wick", (i) => (c[i]!.high > c[i]!.low ? (c[i]!.high - Math.max(c[i]!.open, c[i]!.close)) / (c[i]!.high - c[i]!.low) : 0));
  set("lower_wick", (i) => (c[i]!.high > c[i]!.low ? (Math.min(c[i]!.open, c[i]!.close) - c[i]!.low) / (c[i]!.high - c[i]!.low) : 0));
  set("hl_range", (i) => (c[i]!.high - c[i]!.low) / c[i]!.close);
  set("range_20", (i) => {
    if (i < 19) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - 19; k <= i; k++) {
      hi = Math.max(hi, c[k]!.high);
      lo = Math.min(lo, c[k]!.low);
    }
    return (hi - lo) / c[i]!.close;
  });
  set("vwap_dist", (i) => {
    if (i < 23 || !A(i)) return null;
    let pv = 0;
    let v = 0;
    for (let k = i - 23; k <= i; k++) {
      const tp = (c[k]!.high + c[k]!.low + c[k]!.close) / 3;
      pv += tp * c[k]!.volume;
      v += c[k]!.volume;
    }
    return v > 0 ? (c[i]!.close - pv / v) / A(i)! : null;
  });
  set("ema21_dist", (i) => (i >= 41 && e21[i] != null && A(i) ? (close[i]! - e21[i]!) / A(i)! : null));
  set("price_accel", (i) => (ret[i] != null && ret[i - 1] != null ? ret[i]! - ret[i - 1]! : null));

  set("atr_pct", (i) => (A(i) ? A(i)! / close[i]! : null));
  const std20 = Array.from({ length: n }, (_, i) => rollingStd(lr, 20, i));
  const std5 = Array.from({ length: n }, (_, i) => rollingStd(lr, 5, i));
  set("std_20", (i) => std20[i]!);
  set("realized_vol", (i) => {
    if (i < 20) return null;
    let s = 0;
    for (let k = i - 19; k <= i; k++) s += lr[k]! ** 2;
    return Math.sqrt(s);
  });
  set("vol_pctile", (i) => {
    if (i < 119 || std20[i] == null) return null;
    const w = std20.slice(i - 99, i + 1).filter((x): x is number => x != null);
    return percentileRank(w, std20[i]!);
  });
  set("vol_expansion", (i) => (std5[i] != null && std20[i] ? Math.max(0, std5[i]! / std20[i]! - 1) : null));
  set("vol_contraction", (i) => (std5[i] != null && std20[i] ? Math.max(0, 1 - std5[i]! / std20[i]!) : null));
  set("range_atr", (i) => (A(i) ? (c[i]!.high - c[i]!.low) / A(i)! : null));

  set("ema_slope", (i) => (i >= 46 && e21[i] != null && e21[i - 5] != null && A(i) ? (e21[i]! - e21[i - 5]!) / A(i)! : null));
  set("ema_cross", (i) => (i >= 41 && e9[i] != null && e21[i] != null ? Math.sign(e9[i]! - e21[i]!) : null));
  set("ema50_dist", (i) => (i >= 99 && e50[i] != null && A(i) ? (close[i]! - e50[i]!) / A(i)! : null));
  set("adx", (i) => (dmi.adx[i] != null ? dmi.adx[i]! / 100 : null));
  set("di_diff", (i) => (dmi.plusDI[i] != null && dmi.minusDI[i] != null ? (dmi.plusDI[i]! - dmi.minusDI[i]!) / 100 : null));
  set("trend_persist", (i) => {
    if (i < 20) return null;
    const dir = Math.sign(close[i]! - close[i - 20]!);
    if (dir === 0) return 0;
    let same = 0;
    for (let k = i - 19; k <= i; k++) if (Math.sign(ret[k]!) === dir) same++;
    return same / 20;
  });

  set("rsi_14", (i) => (i >= 42 && r14[i] != null ? r14[i]! / 100 : null));
  set("macd_hist", (i) => (i >= 61 && m.histogram[i] != null && A(i) ? m.histogram[i]! / A(i)! : null));
  set("roc_10", (i) => roc(10, i));
  set("mom_accel", (i) => {
    const a = roc(5, i);
    const b = i >= 5 ? roc(5, i - 5) : null;
    return a !== null && b !== null ? a - b : null;
  });
  set("mom_pctile", (i) => {
    if (i < 110) return null;
    const w: number[] = [];
    for (let k = i - 99; k <= i; k++) w.push(roc(10, k)!);
    return percentileRank(w, roc(10, i)!);
  });

  const st = structureFeatures(ds, atrS);
  for (const [k, v] of Object.entries(st)) col[k] = v;

  const sess = c.map((x) => classifySessions(x.time * 1000, DEFAULT_CONFIG));
  set("sess_asian", (i) => (sess[i]!.active.some((s) => s.id === "asian") ? 1 : 0));
  set("sess_london", (i) => (sess[i]!.active.some((s) => s.id === "london") ? 1 : 0));
  set("sess_ny", (i) => (sess[i]!.active.some((s) => s.id === "newyork") ? 1 : 0));
  set("sess_overlap", (i) => (sess[i]!.overlap ? 1 : 0));
  set("sess_primary", (i) => (sess[i]!.primaryWindow.active ? 1 : 0));
  set("tod_sin", (i) => Math.sin((2 * Math.PI * localHour(c[i]!.time * 1000, "UTC")) / 24));
  set("tod_cos", (i) => Math.cos((2 * Math.PI * localHour(c[i]!.time * 1000, "UTC")) / 24));
  set("dow", (i) => new Date(c[i]!.time * 1000).getUTCDay() / 6);

  const unavailable: { id: string; reason: string }[] = [];
  const tf = tickFeatures(ds, opts.ticks, atrS, interval);
  if (tf) for (const [k, v] of Object.entries(tf)) col[k] = v;
  else for (const d of FEATURE_DEFINITIONS.filter((x) => x.group === "tick")) unavailable.push({ id: d.id, reason: "No valid tick data for this dataset — not generated" });

  const available = FEATURE_DEFINITIONS.filter((d) => col[d.id]).map((d) => d.id);
  const missing: Record<string, number> = {};
  for (const id of available) missing[id] = col[id]!.filter((v) => v === null).length;
  const definitions = FEATURE_DEFINITIONS.filter((d) => available.includes(d.id));
  const regime = regimeSeries(close, atrS, dmi.adx, dmi.plusDI, dmi.minusDI, e21, e50, col["struct_trend"]!);
  return {
    datasetId: ds.id,
    version: FEATURE_VERSION,
    schemaHash: hashString(JSON.stringify(definitions.map((d) => [d.id, d.version, d.description]))),
    computedAt: opts.nowMs ?? 0,
    source: ds.source,
    definitions,
    columns: col,
    available,
    unavailable,
    missing,
    context: { atr: atrS, close, regime, session: sess.map((s) => s.label), time: c.map((x) => x.time) },
  };
}

/** Pairs of features with |Pearson| above `threshold` on rows [from, to) — flagged as redundant. */
export function redundantPairs(fs: FeatureSet, ids: string[], from: number, to: number, threshold = 0.95): { a: string; b: string; r: number }[] {
  const out: { a: string; b: string; r: number }[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const x: number[] = [];
      const y: number[] = [];
      for (let t = from; t < to; t++) {
        const u = fs.columns[ids[i]!]![t];
        const v = fs.columns[ids[j]!]![t];
        if (u != null && v != null) {
          x.push(u);
          y.push(v);
        }
      }
      if (x.length < 30) continue;
      const mx = x.reduce((s, q) => s + q, 0) / x.length;
      const my = y.reduce((s, q) => s + q, 0) / y.length;
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      for (let k = 0; k < x.length; k++) {
        sxy += (x[k]! - mx) * (y[k]! - my);
        sxx += (x[k]! - mx) ** 2;
        syy += (y[k]! - my) ** 2;
      }
      const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
      if (Math.abs(r) >= threshold) out.push({ a: ids[i]!, b: ids[j]!, r });
    }
  }
  return out;
}

/** Bollinger %B helper used by mean-reversion research (causal). */
export function percentB(close: number[]): Series {
  return bollinger(close, 20, 2).percentB;
}
