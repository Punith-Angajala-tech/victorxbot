import { adx, atr, bollinger, efficiencyRatio, ema, lastValue, median } from "../analysis/indicators";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import type { TimeframeStructure } from "./MarketStructureEngine";
import type { Timeframe } from "./types";

export type RegimeClass =
  | "STRONG UPTREND"
  | "WEAK UPTREND"
  | "STRONG DOWNTREND"
  | "WEAK DOWNTREND"
  | "RANGING"
  | "HIGH VOLATILITY"
  | "LOW VOLATILITY"
  | "TRANSITIONAL"
  | "UNKNOWN";

export type VolatilityLevel = "LOW" | "NORMAL" | "HIGH" | "EXTREME";

export interface MarketRegime {
  regime: RegimeClass;
  trendDirection: "up" | "down" | "none" | "unknown";
  volatility: VolatilityLevel | null;
  timeframe: Timeframe;
  sufficient: boolean;
  reason: string;
  metrics: {
    emaFast: number | null;
    emaSlow: number | null;
    emaAligned: "up" | "down" | "none" | null;
    adx: number | null;
    plusDI: number | null;
    minusDI: number | null;
    atr: number | null;
    atrRatio: number | null;
    efficiency: number | null;
    bandwidth: number | null;
    bandwidthRatio: number | null;
    structureTrend: TimeframeStructure["trend"];
    /** Mean body/range over the last 10 bars; low values mean indecision. */
    bodyRatio: number | null;
  };
  computedAt: number;
}

export function classifyVolatilityLevel(ratio: number): VolatilityLevel {
  if (ratio < 0.6) return "LOW";
  if (ratio < 1.4) return "NORMAL";
  if (ratio < 2) return "HIGH";
  return "EXTREME";
}

/** Classify the regime on the configured timeframe. Returns UNKNOWN rather than forcing a label. */
export function detectRegime(q: TimeframeQuality, structure: TimeframeStructure, cfg: EngineConfig, nowMs: number): MarketRegime {
  const r = cfg.regime;
  const candles = q.candles;
  const nullMetrics: MarketRegime["metrics"] = { emaFast: null, emaSlow: null, emaAligned: null, adx: null, plusDI: null, minusDI: null, atr: null, atrRatio: null, efficiency: null, bandwidth: null, bandwidthRatio: null, structureTrend: structure.trend, bodyRatio: null };
  const need = Math.max(r.minBars, 3 * 14 + 2);
  if (candles.length < need) {
    return { regime: "UNKNOWN", trendDirection: "unknown", volatility: null, timeframe: q.timeframe, sufficient: false, reason: `Needs ${need} completed ${q.timeframe} bars, have ${candles.length}`, metrics: nullMetrics, computedAt: nowMs };
  }
  const closes = candles.map((c) => c.close);
  const emaFast = lastValue(ema(closes, 21));
  const emaSlow = lastValue(ema(closes, 50));
  const price = closes.at(-1)!;
  const emaAligned: "up" | "down" | "none" | null = emaFast === null || emaSlow === null ? null : price > emaFast && emaFast > emaSlow ? "up" : price < emaFast && emaFast < emaSlow ? "down" : "none";
  const dmi = adx(candles, 14);
  const a = lastValue(dmi.adx);
  const pdi = lastValue(dmi.plusDI);
  const mdi = lastValue(dmi.minusDI);
  const atrS = atr(candles, 14);
  const atr14 = lastValue(atrS);
  const med = median(atrS.slice(-r.atrMedianBars).filter((v): v is number => v !== null));
  const atrRatio = atr14 !== null && med ? atr14 / med : null;
  const efficiency = efficiencyRatio(closes, 20);
  const bb = bollinger(closes, 20, 2);
  const bandwidth = lastValue(bb.bandwidth);
  const bwMed = median(bb.bandwidth.slice(-r.atrMedianBars).filter((v): v is number => v !== null));
  const bandwidthRatio = bandwidth !== null && bwMed ? bandwidth / bwMed : null;
  const last10 = candles.slice(-10);
  const bodyRatio = last10.reduce((s, c) => s + (c.high > c.low ? Math.abs(c.close - c.open) / (c.high - c.low) : 0), 0) / last10.length;
  const metrics: MarketRegime["metrics"] = { emaFast, emaSlow, emaAligned, adx: a, plusDI: pdi, minusDI: mdi, atr: atr14, atrRatio, efficiency, bandwidth, bandwidthRatio, structureTrend: structure.trend, bodyRatio };
  const volatility = atrRatio === null ? null : classifyVolatilityLevel(atrRatio);

  if (a === null || pdi === null || mdi === null || atrRatio === null || emaAligned === null) {
    return { regime: "UNKNOWN", trendDirection: "unknown", volatility, timeframe: q.timeframe, sufficient: false, reason: "Indicators still warming up", metrics, computedAt: nowMs };
  }
  const base = { volatility, timeframe: q.timeframe, sufficient: true, metrics, computedAt: nowMs };
  if (atrRatio >= r.highVolAtrRatio) return { ...base, regime: "HIGH VOLATILITY", trendDirection: pdi > mdi ? "up" : "down", reason: `ATR ${atrRatio.toFixed(2)}× its ${r.atrMedianBars}-bar median (≥ ${r.highVolAtrRatio}×)` };
  if (atrRatio <= r.lowVolAtrRatio) return { ...base, regime: "LOW VOLATILITY", trendDirection: "none", reason: `ATR ${atrRatio.toFixed(2)}× its median (≤ ${r.lowVolAtrRatio}×) — contraction` };

  const diUp = pdi > mdi;
  const structUp = structure.trend === "bullish";
  const structDown = structure.trend === "bearish";
  if (emaAligned === "up" && diUp) {
    if (a >= r.strongAdx && structUp) return { ...base, regime: "STRONG UPTREND", trendDirection: "up", reason: `EMA21 > EMA50, +DI > −DI, ADX ${a.toFixed(1)} ≥ ${r.strongAdx}, bullish structure` };
    if (a >= r.weakAdx) return { ...base, regime: "WEAK UPTREND", trendDirection: "up", reason: `EMA21 > EMA50, +DI > −DI, ADX ${a.toFixed(1)}${structUp ? "" : ", structure not yet bullish"}` };
  }
  if (emaAligned === "down" && !diUp) {
    if (a >= r.strongAdx && structDown) return { ...base, regime: "STRONG DOWNTREND", trendDirection: "down", reason: `EMA21 < EMA50, −DI > +DI, ADX ${a.toFixed(1)} ≥ ${r.strongAdx}, bearish structure` };
    if (a >= r.weakAdx) return { ...base, regime: "WEAK DOWNTREND", trendDirection: "down", reason: `EMA21 < EMA50, −DI > +DI, ADX ${a.toFixed(1)}${structDown ? "" : ", structure not yet bearish"}` };
  }
  if (a < r.weakAdx && efficiency !== null && efficiency < r.rangingEfficiency) return { ...base, regime: "RANGING", trendDirection: "none", reason: `ADX ${a.toFixed(1)} < ${r.weakAdx} and efficiency ${efficiency.toFixed(2)} < ${r.rangingEfficiency}` };
  return { ...base, regime: "TRANSITIONAL", trendDirection: "none", reason: "Trend inputs disagree (EMA, DMI, ADX and structure not aligned)" };
}
