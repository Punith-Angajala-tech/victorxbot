import type { Candle, Tick } from "../market/types";
import { mid } from "../market/types";
import { getPrimarySession, getTradingSession, type TradingSession } from "../session";
import { anchoredVwap, atr, efficiencyRatio, ema, lastValue, median, rsi } from "./indicators";
import type { Bias, LayerResult } from "./types";

const f2 = (n: number | null) => (n === null ? "—" : n.toFixed(2));

/* ------------------------------------------------------------------ */
/* Algorithm A — Market regime & session filter                        */
/* ------------------------------------------------------------------ */

export type VolatilityClass = "low" | "normal" | "high" | "extreme";

export interface RegimeData {
  session: TradingSession;
  inPrimarySession: boolean;
  spread: number;
  spreadOk: boolean;
  atr14: number | null;
  atrRatio: number | null;
  volatility: VolatilityClass | null;
  efficiency: number | null;
  noisy: boolean;
}

export function classifyVolatility(ratio: number): VolatilityClass {
  if (ratio < 0.7) return "low";
  if (ratio < 1.3) return "normal";
  if (ratio < 2) return "high";
  return "extreme";
}

export function runRegimeFilter(input: {
  candles: Candle[];
  spread: number;
  nowMs: number;
  maxSpread?: number;
}): LayerResult<RegimeData> {
  const { candles, spread, nowMs, maxSpread = 0.5 } = input;
  const atrSeries = atr(candles, 14);
  const atr14 = lastValue(atrSeries);
  const recent = atrSeries.slice(-120).filter((v): v is number => v !== null);
  const med = median(recent);
  const atrRatio = atr14 !== null && med ? atr14 / med : null;
  const volatility = atrRatio === null ? null : classifyVolatility(atrRatio);
  const efficiency = efficiencyRatio(
    candles.map((c) => c.close),
    20,
  );
  const noisy = efficiency !== null && efficiency < 0.12;
  const spreadOk = spread <= maxSpread;
  const session = getTradingSession(nowMs);
  const inPrimarySession = getPrimarySession(nowMs).active;
  const pass = spreadOk && volatility !== null && volatility !== "low" && volatility !== "extreme" && !noisy;

  return {
    id: "A",
    name: "Market regime & session filter",
    bias: "neutral",
    pass,
    summary: pass
      ? `Tradable regime: ${volatility} volatility, spread ${spread.toFixed(2)}.`
      : !spreadOk
        ? "Spread above threshold."
        : noisy
          ? "Price action too noisy (low efficiency)."
          : `Volatility ${volatility ?? "unknown"} — outside the analysable band.`,
    metrics: [
      { label: "Session", value: session },
      { label: "Primary window", value: inPrimarySession ? "Active" : "Outside", tone: inPrimarySession ? "bull" : "muted" },
      { label: "Spread", value: spread.toFixed(2), tone: spreadOk ? "bull" : "bear" },
      { label: "ATR(14)", value: f2(atr14) },
      { label: "ATR / median", value: atrRatio === null ? "—" : `${atrRatio.toFixed(2)}×` },
      { label: "Efficiency(20)", value: efficiency === null ? "—" : efficiency.toFixed(2), tone: noisy ? "warn" : undefined },
    ],
    data: { session, inPrimarySession, spread, spreadOk, atr14, atrRatio, volatility, efficiency, noisy },
  };
}

/* ------------------------------------------------------------------ */
/* Algorithm B — Liquidity sweep & fair value gaps                     */
/* ------------------------------------------------------------------ */

export interface Swing {
  index: number;
  time: number;
  price: number;
  type: "high" | "low";
}

/** Fractal swings: bar's high (low) strictly exceeds `lookback` bars on each side. */
export function findSwings(candles: Candle[], lookback = 2): Swing[] {
  const out: Swing[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const c = candles[i]!;
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= lookback; k++) {
      const l = candles[i - k]!;
      const r = candles[i + k]!;
      if (!(c.high > l.high && c.high > r.high)) isHigh = false;
      if (!(c.low < l.low && c.low < r.low)) isLow = false;
    }
    if (isHigh) out.push({ index: i, time: c.time, price: c.high, type: "high" });
    if (isLow) out.push({ index: i, time: c.time, price: c.low, type: "low" });
  }
  return out;
}

export interface Sweep {
  direction: "bullish" | "bearish";
  index: number;
  sweptLevel: number;
}

/**
 * A sweep: within the last `window` bars a bar trades through a confirmed swing
 * level and closes back on the other side of it.
 */
export function detectSweep(candles: Candle[], swings: Swing[], window = 6, lookback = 2): Sweep | null {
  for (let j = candles.length - 1; j >= Math.max(0, candles.length - window); j--) {
    const c = candles[j]!;
    const confirmed = swings.filter((s) => s.index + lookback < j);
    const lastLow = [...confirmed].reverse().find((s) => s.type === "low");
    const lastHigh = [...confirmed].reverse().find((s) => s.type === "high");
    if (lastLow && c.low < lastLow.price && c.close > lastLow.price) {
      return { direction: "bullish", index: j, sweptLevel: lastLow.price };
    }
    if (lastHigh && c.high > lastHigh.price && c.close < lastHigh.price) {
      return { direction: "bearish", index: j, sweptLevel: lastHigh.price };
    }
  }
  return null;
}

export interface FairValueGap {
  index: number;
  type: "bullish" | "bearish";
  top: number;
  bottom: number;
  mitigated: boolean;
}

/** Three-bar imbalances. Mitigated once a later bar trades back through the far edge. */
export function detectFVGs(candles: Candle[]): FairValueGap[] {
  const out: FairValueGap[] = [];
  for (let i = 2; i < candles.length; i++) {
    const a = candles[i - 2]!;
    const c = candles[i]!;
    let gap: FairValueGap | null = null;
    if (a.high < c.low) gap = { index: i, type: "bullish", bottom: a.high, top: c.low, mitigated: false };
    else if (a.low > c.high) gap = { index: i, type: "bearish", bottom: c.high, top: a.low, mitigated: false };
    if (!gap) continue;
    for (let k = i + 1; k < candles.length; k++) {
      const n = candles[k]!;
      if (gap.type === "bullish" ? n.low <= gap.bottom : n.high >= gap.top) {
        gap.mitigated = true;
        break;
      }
    }
    out.push(gap);
  }
  return out;
}

export interface LiquidityData {
  swingHigh: number | null;
  swingLow: number | null;
  sweep: Sweep | null;
  openFvgs: FairValueGap[];
  displacement: number | null;
  structureShift: boolean;
}

export function runLiquidityAnalysis(input: { candles: Candle[] }): LayerResult<LiquidityData> {
  const candles = input.candles.slice(-150);
  const swings = findSwings(candles);
  const sweep = detectSweep(candles, swings);
  const fvgs = detectFVGs(candles);
  const openFvgs = fvgs.filter((g) => !g.mitigated && g.index >= candles.length - 40);
  const atr14 = lastValue(atr(candles, 14));
  const last = candles.at(-1);
  const displacement = last && atr14 ? Math.abs(last.close - last.open) / atr14 : null;
  const swingHigh = [...swings].reverse().find((s) => s.type === "high")?.price ?? null;
  const swingLow = [...swings].reverse().find((s) => s.type === "low")?.price ?? null;

  // Reversal structure: after the sweep, price closes beyond the opposing swing that preceded it.
  let structureShift = false;
  if (sweep) {
    const before = swings.filter((s) => s.index < sweep.index);
    const opposing = [...before].reverse().find((s) => s.type === (sweep.direction === "bullish" ? "high" : "low"));
    if (opposing) {
      structureShift = candles
        .slice(sweep.index)
        .some((c) => (sweep.direction === "bullish" ? c.close > opposing.price : c.close < opposing.price));
    }
  }

  const bias: Bias = sweep ? sweep.direction : "neutral";
  return {
    id: "B",
    name: "Liquidity sweep & FVG",
    bias,
    pass: sweep !== null,
    summary: sweep
      ? `${sweep.direction === "bullish" ? "Sell-side" : "Buy-side"} liquidity swept at ${sweep.sweptLevel.toFixed(2)}${structureShift ? " with structure shift." : "."}`
      : "No recent liquidity sweep.",
    metrics: [
      { label: "Swing high", value: f2(swingHigh) },
      { label: "Swing low", value: f2(swingLow) },
      { label: "Sweep", value: sweep ? sweep.direction : "none", tone: sweep ? (sweep.direction === "bullish" ? "bull" : "bear") : "muted" },
      { label: "Open FVGs", value: String(openFvgs.length) },
      { label: "Displacement", value: displacement === null ? "—" : `${displacement.toFixed(2)}× ATR` },
      { label: "Structure shift", value: structureShift ? "Yes" : "No", tone: structureShift ? "bull" : "muted" },
    ],
    data: { swingHigh, swingLow, sweep, openFvgs, displacement, structureShift },
  };
}

/* ------------------------------------------------------------------ */
/* Algorithm C — VWAP & EMA confluence                                 */
/* ------------------------------------------------------------------ */

export interface ConfluenceData {
  price: number | null;
  vwap: number | null;
  vwapAnchor: number | null;
  vwapAnchorIsSession: boolean;
  ema9: number | null;
  ema21: number | null;
  ema50m5: number | null;
  bullVotes: number;
  bearVotes: number;
}

export function runConfluence(input: { candles1m: Candle[]; candles5m: Candle[]; nowMs: number }): LayerResult<ConfluenceData> {
  const { candles1m, candles5m, nowMs } = input;
  const closes = candles1m.map((c) => c.close);
  const price = closes.at(-1) ?? null;
  const sessionAnchor = Math.floor(getPrimarySession(nowMs).lastStart / 1000);
  const firstTime = candles1m[0]?.time ?? null;
  const vwapAnchorIsSession = firstTime !== null && sessionAnchor >= firstTime;
  const vwapAnchor = vwapAnchorIsSession ? sessionAnchor : firstTime;
  const vwap = vwapAnchor === null ? null : lastValue(anchoredVwap(candles1m, vwapAnchor));
  const ema9 = lastValue(ema(closes, 9));
  const ema21 = lastValue(ema(closes, 21));
  const ema50m5 = lastValue(ema(candles5m.map((c) => c.close), 50));

  const votes: Array<boolean | null> = [
    price !== null && vwap !== null ? price > vwap : null,
    ema9 !== null && ema21 !== null ? ema9 > ema21 : null,
    price !== null && ema50m5 !== null ? price > ema50m5 : null,
  ];
  const bullVotes = votes.filter((v) => v === true).length;
  const bearVotes = votes.filter((v) => v === false).length;
  const bias: Bias = bullVotes === 3 ? "bullish" : bearVotes === 3 ? "bearish" : "neutral";

  return {
    id: "C",
    name: "VWAP & EMA confluence",
    bias,
    pass: bias !== "neutral",
    summary:
      bias === "neutral"
        ? `Mixed alignment (${bullVotes} up / ${bearVotes} down).`
        : `Full ${bias} alignment across VWAP, EMA 9/21 and 5m EMA 50.`,
    metrics: [
      { label: vwapAnchorIsSession ? "Session VWAP" : "VWAP (data start)", value: f2(vwap) },
      { label: "EMA 9", value: f2(ema9) },
      { label: "EMA 21", value: f2(ema21) },
      { label: "EMA 50 · 5m", value: f2(ema50m5) },
      { label: "Alignment", value: `${Math.max(bullVotes, bearVotes)}/3`, tone: bias === "bullish" ? "bull" : bias === "bearish" ? "bear" : "muted" },
    ],
    data: { price, vwap, vwapAnchor, vwapAnchorIsSession, ema9, ema21, ema50m5, bullVotes, bearVotes },
  };
}

/* ------------------------------------------------------------------ */
/* Algorithm D — Tick velocity & RSI                                   */
/* ------------------------------------------------------------------ */

export interface VelocityData {
  windowMs: number;
  upTicks: number;
  downTicks: number;
  imbalance: number;
  rsi7: number | null;
  exhaustion: "overbought" | "oversold" | null;
}

export function classifyTicks(ticks: Tick[]): { up: number; down: number } {
  let up = 0;
  let down = 0;
  for (let i = 1; i < ticks.length; i++) {
    const d = mid(ticks[i]!) - mid(ticks[i - 1]!);
    if (d > 0) up++;
    else if (d < 0) down++;
  }
  return { up, down };
}

export function runTickVelocity(input: { ticks: Tick[]; candles: Candle[]; nowMs: number; windowMs?: number }): LayerResult<VelocityData> {
  const { ticks, candles, nowMs, windowMs = 5000 } = input;
  const windowTicks = ticks.filter((t) => t.time > nowMs - windowMs);
  const { up, down } = classifyTicks(windowTicks);
  const imbalance = up + down === 0 ? 0 : (up - down) / (up + down);
  const rsi7 = lastValue(rsi(candles.map((c) => c.close), 7));
  const exhaustion = rsi7 === null ? null : rsi7 >= 75 ? "overbought" : rsi7 <= 25 ? "oversold" : null;

  let bias: Bias = "neutral";
  if (imbalance >= 0.2 && exhaustion !== "overbought") bias = "bullish";
  else if (imbalance <= -0.2 && exhaustion !== "oversold") bias = "bearish";

  return {
    id: "D",
    name: "Tick velocity & RSI",
    bias,
    pass: bias !== "neutral",
    summary:
      bias === "neutral"
        ? exhaustion
          ? `Momentum ${exhaustion}; imbalance not confirming.`
          : "Tick flow balanced."
        : `${bias === "bullish" ? "Upward" : "Downward"} tick pressure ${(Math.abs(imbalance) * 100).toFixed(0)}%${exhaustion ? ` against ${exhaustion} RSI (reversal confirmation).` : "."}`,
    metrics: [
      { label: "Window", value: `${windowMs / 1000}s` },
      { label: "Up / down ticks", value: `${up} / ${down}` },
      { label: "Imbalance", value: `${(imbalance * 100).toFixed(0)}%`, tone: imbalance > 0.2 ? "bull" : imbalance < -0.2 ? "bear" : "muted" },
      { label: "RSI 7", value: rsi7 === null ? "—" : rsi7.toFixed(1), tone: exhaustion ? "warn" : undefined },
      { label: "Exhaustion", value: exhaustion ?? "none" },
    ],
    data: { windowMs, upTicks: up, downTicks: down, imbalance, rsi7, exhaustion },
  };
}
