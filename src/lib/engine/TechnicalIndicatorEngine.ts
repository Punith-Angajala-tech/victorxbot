import { adx, anchoredVwap, atr, bollinger, ema, lastValue, macd, rsi, type Series } from "../analysis/indicators";
import type { Candle } from "../market/types";
import type { EngineConfig } from "./config";
import type { TimeframeQuality } from "./DataValidationService";
import { fx } from "./scoring";
import type { Timeframe, Vote } from "./types";

export interface IndicatorReading {
  id: string;
  name: string;
  timeframe: Timeframe;
  value: number | null;
  display: string;
  interpretation: string;
  vote: Vote;
  /** Open time of the completed bar the value belongs to, UTC seconds. */
  time: number | null;
  valid: boolean;
  /** Completed bars required before the value is trusted. */
  warmupBars: number;
  availableBars: number;
  reason: string | null;
  /** Numeric diagnostic values; display text is not a source of audit data. */
  components?: Record<string, number | null>;
}

/** Warm-up rules: SMA-seeded EMA needs 2×period; Wilder RSI/ATR 3×/2×; ADX 3×; MACD 2×slow + signal; BB = period. */
export const WARMUP = {
  ema: (p: number) => 2 * p,
  rsi: (p: number) => 3 * p,
  atr: (p: number) => 2 * p,
  adx: (p: number) => 3 * p,
  macd: (slow = 26, signal = 9) => 2 * slow + signal,
  bollinger: (p: number) => p,
};

const at = (s: Series, i: number) => (i >= 0 && i < s.length ? (s[i] ?? null) : null);

function reading(base: Omit<IndicatorReading, "valid" | "reason" | "display"> & { display?: string }, candles: Candle[]): IndicatorReading {
  const enough = candles.length >= base.warmupBars;
  const valid = enough && base.value !== null && Number.isFinite(base.value);
  return {
    ...base,
    value: valid ? base.value : null,
    vote: valid ? base.vote : "neutral",
    display: valid ? (base.display ?? fx(base.value)) : "—",
    interpretation: valid ? base.interpretation : "Unavailable",
    valid,
    reason: valid ? null : !enough ? `Warm-up: ${candles.length}/${base.warmupBars} completed bars` : "Not computable",
    ...(base.components ? { components: base.components } : {}),
  };
}

function rsiAverages(values: number[], period: number): { averageGain: number | null; averageLoss: number | null } {
  if (period < 1 || values.length <= period) return { averageGain: null, averageLoss: null };
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const current = values[i];
    const previous = values[i - 1];
    if (current === undefined || previous === undefined) return { averageGain: null, averageLoss: null };
    const change = current - previous;
    if (change > 0) gain += change;
    else loss -= change;
  }
  let averageGain = gain / period;
  let averageLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const current = values[i];
    const previous = values[i - 1];
    if (current === undefined || previous === undefined) return { averageGain: null, averageLoss: null };
    const change = current - previous;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  return { averageGain, averageLoss };
}

/** EMA stack: votes only when every faster average is above (below) the next slower one. */
function emaStack(candles: Candle[], tf: Timeframe, periods: number[], withPrice: boolean): IndicatorReading {
  const closes = candles.map((c) => c.close);
  const values = periods.map((p) => lastValue(ema(closes, p)));
  const components = Object.fromEntries(periods.map((period, i) => [`EMA${period}`, values[i] ?? null]));
  const price = closes.at(-1) ?? null;
  const chain = withPrice ? [price, ...values] : values;
  const ok = chain.every((v) => v !== null);
  let vote: Vote = "neutral";
  if (ok) {
    const nums = chain as number[];
    if (nums.every((v, i) => i === 0 || nums[i - 1]! > v)) vote = "bullish";
    else if (nums.every((v, i) => i === 0 || nums[i - 1]! < v)) vote = "bearish";
  }
  const label = periods.map((p) => `EMA${p}`).join("/");
  return reading(
    {
      id: `${tf}-ema-${periods.join("-")}`,
      name: withPrice ? `Price vs ${label}` : label,
      timeframe: tf,
      value: values[0] ?? null,
      components,
      display: values.map((v) => fx(v)).join(" / "),
      interpretation:
        vote === "bullish" ? `${withPrice ? "Price > " : ""}${periods.map((p) => `EMA${p}`).join(" > ")} — bullish alignment (not a guaranteed signal)` : vote === "bearish" ? `${withPrice ? "Price < " : ""}${periods.map((p) => `EMA${p}`).join(" < ")} — bearish alignment` : "Averages not stacked — no alignment",
      vote,
      time: candles.at(-1)?.time ?? null,
      warmupBars: WARMUP.ema(Math.max(...periods)),
      availableBars: candles.length,
    },
    candles,
  );
}

function rsiReading(candles: Candle[], tf: Timeframe, period: number): IndicatorReading {
  const closes = candles.map((c) => c.close);
  const v = lastValue(rsi(closes, period));
  const averages = rsiAverages(closes, period);
  let vote: Vote = "neutral";
  let interp = "Neutral momentum (45–55)";
  if (v !== null) {
    if (v >= 80) interp = "Stretched above 80 — no directional vote (exhaustion risk)";
    else if (v <= 20) interp = "Stretched below 20 — no directional vote (exhaustion risk)";
    else if (v > 55) {
      vote = "bullish";
      interp = "Above 55 — bullish momentum";
    } else if (v < 45) {
      vote = "bearish";
      interp = "Below 45 — bearish momentum";
    }
  }
  return reading({ id: `${tf}-rsi${period}`, name: `RSI ${period}`, timeframe: tf, value: v, components: { RSI: v, averageGain: averages.averageGain, averageLoss: averages.averageLoss }, display: fx(v, 1), interpretation: interp, vote, time: candles.at(-1)?.time ?? null, warmupBars: WARMUP.rsi(period), availableBars: candles.length }, candles);
}

/** VWAP anchored at 00:00 UTC of the latest bar's day. Unavailable unless the data covers the anchor. */
export function dailyVwap(candles: Candle[]): { value: number | null; anchor: number | null; covered: boolean } {
  const last = candles.at(-1);
  if (!last) return { value: null, anchor: null, covered: false };
  const anchor = Math.floor(last.time / 86_400) * 86_400;
  const covered = (candles[0]?.time ?? Infinity) <= anchor;
  if (!covered) return { value: null, anchor, covered };
  return { value: lastValue(anchoredVwap(candles, anchor)), anchor, covered };
}

export interface IndicatorSet {
  readings: IndicatorReading[];
  byTimeframe: Record<Timeframe, IndicatorReading[]>;
  atr5m: number | null;
  vwap: { value: number | null; anchor: number | null; timeframe: Timeframe | null };
}

export function computeIndicators(q: Record<Timeframe, TimeframeQuality>, _cfg: EngineConfig): IndicatorSet {
  const byTimeframe: Record<Timeframe, IndicatorReading[]> = { "1m": [], "5m": [], "15m": [], "1h": [], "4h": [] };
  const c1 = q["1m"].candles;
  const c5 = q["5m"].candles;
  const c15 = q["15m"].candles;

  // 1M: EMA 9/21, RSI 7, VWAP
  byTimeframe["1m"].push(emaStack(c1, "1m", [9, 21], false), rsiReading(c1, "1m", 7));
  let vw = dailyVwap(c1);
  let vwTf: Timeframe | null = "1m";
  if (!vw.covered) {
    vw = dailyVwap(c5);
    vwTf = vw.covered ? "5m" : null;
  }
  const price1 = c1.at(-1)?.close ?? null;
  const vwVote: Vote = vw.value === null || price1 === null ? "neutral" : price1 > vw.value ? "bullish" : price1 < vw.value ? "bearish" : "neutral";
  byTimeframe["1m"].push({
    id: "1m-vwap",
    name: vwTf === "5m" ? "Daily VWAP (from 5m bars)" : "Daily VWAP",
    timeframe: "1m",
    value: vw.value,
    components: { VWAP: vw.value },
    display: fx(vw.value),
    interpretation: vw.value === null ? "Unavailable" : `Price ${vwVote === "bullish" ? "above" : vwVote === "bearish" ? "below" : "at"} the 00:00 UTC-anchored VWAP`,
    vote: vw.value === null ? "neutral" : vwVote,
    time: c1.at(-1)?.time ?? null,
    valid: vw.value !== null,
    warmupBars: 1,
    availableBars: c1.length,
    reason: vw.value === null ? "Bars do not reach back to the 00:00 UTC anchor" : null,
  });

  // 5M: EMA 9/21/50, RSI 14, ATR 14, Bollinger (context)
  byTimeframe["5m"].push(emaStack(c5, "5m", [9, 21, 50], false), rsiReading(c5, "5m", 14));
  const atr5 = lastValue(atr(c5, 14));
  byTimeframe["5m"].push(reading({ id: "5m-atr14", name: "ATR 14", timeframe: "5m", value: atr5, components: { ATR14: atr5 }, interpretation: "Volatility measure — no directional vote", vote: "neutral", time: c5.at(-1)?.time ?? null, warmupBars: WARMUP.atr(14), availableBars: c5.length }, c5));
  const bb = bollinger(c5.map((c) => c.close), 20, 2);
  const pb = lastValue(bb.percentB);
  const bw = lastValue(bb.bandwidth);
  const bbMiddle = lastValue(bb.middle);
  const bbUpper = lastValue(bb.upper);
  const bbLower = lastValue(bb.lower);
  const bbDeviation = bbMiddle !== null && bbUpper !== null ? (bbUpper - bbMiddle) / 2 : null;
  byTimeframe["5m"].push(
    reading(
      {
        id: "5m-bb",
        name: "Bollinger %B (20, 2)",
        timeframe: "5m",
        value: pb,
        components: { middle: bbMiddle, upper: bbUpper, lower: bbLower, standardDeviation: bbDeviation, percentB: pb, bandwidth: bw },
        display: `${fx(pb, 2)} · bw ${bw === null ? "—" : (bw * 100).toFixed(2)}%`,
        interpretation: pb === null ? "" : pb > 1 ? "Closed above the upper band — extended" : pb < 0 ? "Closed below the lower band — extended" : "Inside the bands — context only",
        vote: "neutral",
        time: c5.at(-1)?.time ?? null,
        warmupBars: WARMUP.bollinger(20),
        availableBars: c5.length,
      },
      c5,
    ),
  );

  // 15M: EMA 21/50, ADX 14, MACD
  byTimeframe["15m"].push(emaStack(c15, "15m", [21, 50], true));
  const dmi = adx(c15, 14);
  const a = lastValue(dmi.adx);
  const pdi = lastValue(dmi.plusDI);
  const mdi = lastValue(dmi.minusDI);
  const adxVote: Vote = a === null || pdi === null || mdi === null || a < 20 ? "neutral" : pdi > mdi ? "bullish" : "bearish";
  byTimeframe["15m"].push(
    reading(
      {
        id: "15m-adx14",
        name: "ADX 14 (+DI / −DI)",
        timeframe: "15m",
        value: a,
        components: { ADX: a, plusDI: pdi, minusDI: mdi },
        display: `${fx(a, 1)} (${fx(pdi, 1)} / ${fx(mdi, 1)})`,
        interpretation: a === null ? "" : a < 20 ? "ADX < 20 — weak trend, no vote" : `ADX ${a >= 25 ? "≥ 25 strong" : "20–25 developing"} trend, ${adxVote === "bullish" ? "+DI leads" : "−DI leads"}`,
        vote: adxVote,
        time: c15.at(-1)?.time ?? null,
        warmupBars: WARMUP.adx(14),
        availableBars: c15.length,
      },
      c15,
    ),
  );
  const m = macd(c15.map((c) => c.close));
  const line = lastValue(m.line);
  const sig = lastValue(m.signal);
  const hist = at(m.histogram, m.histogram.length - 1);
  const macdVote: Vote = line === null || sig === null || hist === null ? "neutral" : hist > 0 && line > sig ? "bullish" : hist < 0 && line < sig ? "bearish" : "neutral";
  byTimeframe["15m"].push(
    reading(
      {
        id: "15m-macd",
        name: "MACD (12, 26, 9)",
        timeframe: "15m",
        value: hist,
        components: { MACD: line, signal: sig, histogram: hist },
        display: `${fx(line)} / ${fx(sig)} · h ${fx(hist)}`,
        interpretation: macdVote === "bullish" ? "Line above signal, histogram positive" : macdVote === "bearish" ? "Line below signal, histogram negative" : "No MACD alignment",
        vote: macdVote,
        time: c15.at(-1)?.time ?? null,
        warmupBars: WARMUP.macd(),
        availableBars: c15.length,
      },
      c15,
    ),
  );

  // 1H / 4H: EMA 50/200 higher-timeframe confirmation
  for (const tf of ["1h", "4h"] as const) byTimeframe[tf].push(emaStack(q[tf].candles, tf, [50, 200], true));

  const readings = (Object.keys(byTimeframe) as Timeframe[]).flatMap((tf) => byTimeframe[tf]);
  return { readings, byTimeframe, atr5m: atr5, vwap: { value: vw.value, anchor: vw.anchor, timeframe: vwTf } };
}
