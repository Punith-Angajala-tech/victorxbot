import type { Candle } from "../../market/types";
import type { LiquidityAnalysis } from "../LiquidityEngine";
import { anatomy } from "../PriceActionEngine";
import type { MarketAnalysis } from "../SignalGenerationOrchestrator";
import type { Side } from "../types";
import type { ScalperConfig, SetupFamily } from "./config";
import type { AlignmentReport, SetupCandidate } from "./types";

export interface SetupContext {
  analysis: MarketAnalysis;
  alignment: AlignmentReport;
  liquidity15m: LiquidityAnalysis;
  cfg: ScalperConfig;
}

const BAR5 = 300;
const opp = (s: Side): Side => (s === "bullish" ? "bearish" : "bullish");

function ageBars(c5: Candle[], time: number): number {
  const last = c5.at(-1)?.time ?? time;
  return Math.max(0, Math.round((last - time) / BAR5));
}

function base(ctx: SetupContext, family: SetupFamily, side: Side, anchorTime: number, partial: Omit<SetupCandidate, "candidateId" | "family" | "side" | "detectedAt" | "configVersion" | "dataQuality">): SetupCandidate {
  return {
    candidateId: `${family}-${side === "bullish" ? "B" : "S"}-${anchorTime}`,
    family,
    side,
    detectedAt: ctx.analysis.computedAt,
    dataQuality: ctx.analysis.data.qualityScore / 100,
    configVersion: ctx.cfg.version,
    ...partial,
  };
}

/** Records higher-timeframe agreement/conflict for a side without hiding either. */
function htfEvidence(ctx: SetupContext, side: Side, supporting: string[], conflicting: string[]) {
  for (const v of ctx.alignment.views) {
    if (v.bias === "missing" || v.bias === "neutral") continue;
    (v.bias === side ? supporting : conflicting).push(`${v.timeframe} ${v.bias} (${v.detail})`);
  }
}

function lastCandle1m(a: MarketAnalysis) {
  return a.data.timeframes["1m"].candles.at(-1) ?? null;
}

function momentumRecovery(a: MarketAnalysis, side: Side): boolean | null {
  const c = lastCandle1m(a);
  if (!c) return null;
  return side === "bullish" ? c.close > c.open : c.close < c.open;
}

export function detectTrendContinuation(ctx: SetupContext): SetupCandidate | null {
  const { analysis: a, cfg } = ctx;
  const s15 = a.structure["15m"];
  const s5 = a.structure["5m"];
  if (s15.trend !== "bullish" && s15.trend !== "bearish") return null;
  const side: Side = s15.trend;
  const ev = s5.lastEvent;
  if (!ev || ev.type !== "BOS" || ev.direction !== side) return null;
  const swingType = side === "bullish" ? "low" : "high";
  const swing = [...s5.swings].reverse().find((s) => s.type === swingType && s.time >= ev.time - 20 * BAR5);
  const price = a.reference;
  const atr = a.indicators.atr5m;
  if (!swing || price === null || atr === null) return null;
  const pulledBack = side === "bullish" ? price - swing.price <= (cfg.setup.pullbackTolAtr + cfg.entry.maxDeviationAtr) * atr && price > swing.price : swing.price - price <= (cfg.setup.pullbackTolAtr + cfg.entry.maxDeviationAtr) * atr && price < swing.price;
  if (!pulledBack) return null;
  const supporting = [`15m trend ${side}`, `5m BOS ${side} at ${ev.price.toFixed(2)}`, `Pullback to 5m swing ${swingType} ${swing.price.toFixed(2)}`];
  const conflicting: string[] = [];
  const rec = momentumRecovery(a, side);
  if (rec === true) supporting.push("1m momentum recovery candle");
  else conflicting.push("No 1m momentum recovery yet");
  htfEvidence(ctx, side, supporting, conflicting);
  return base(ctx, "TREND_CONTINUATION", side, swing.time, {
    sourceCandles: [ev.time, swing.time],
    supporting,
    conflicting,
    ageBars: ageBars(a.data.timeframes["5m"].candles, ev.time),
    entryCondition: `Hold above/below the 5m swing ${swingType} with 1m recovery`,
    invalidationCondition: `5m close beyond swing ${swingType} ${swing.price.toFixed(2)}`,
    entryAnchor: { price: swing.price, source: `5m swing ${swingType} (pullback)`, timeframe: "5m" },
    structuralInvalidation: { price: swing.price, source: `5m swing ${swingType}`, timeframe: "5m" },
  });
}

export function detectBreakoutRetest(ctx: SetupContext): SetupCandidate | null {
  const { analysis: a, cfg } = ctx;
  const liq = a.layers[1].data.liquidity5m;
  const atr = a.indicators.atr5m;
  const c5 = a.data.timeframes["5m"].candles;
  const bo = [...liq.breakouts].reverse().find((b) => b.kind === "breakout");
  if (!bo || atr === null) return null;
  const side = bo.direction;
  const after = c5.filter((c) => c.time > bo.time);
  const tol = cfg.setup.retestTolAtr * atr;
  const retest = after.find((c) => (side === "bullish" ? c.low <= bo.level + tol && c.close > bo.level : c.high >= bo.level - tol && c.close < bo.level));
  if (!retest) return null;
  const breakBar = c5.find((c) => c.time === bo.time);
  const disp = breakBar ? Math.abs(breakBar.close - breakBar.open) / atr : 0;
  const supporting = [`5m breakout ${side} through ${bo.level.toFixed(2)}`, `Retest held at ${retest.time}`];
  const conflicting: string[] = [];
  if (disp >= cfg.setup.minDisplacementBodyAtr * 0.5) supporting.push(`Breakout body ${disp.toFixed(2)}× ATR`);
  else conflicting.push(`Weak breakout body ${disp.toFixed(2)}× ATR`);
  htfEvidence(ctx, side, supporting, conflicting);
  const swingType = side === "bullish" ? "low" : "high";
  const inv = [...a.structure["5m"].swings].reverse().find((s) => s.type === swingType && (side === "bullish" ? s.price < bo.level : s.price > bo.level));
  return base(ctx, "BREAKOUT_RETEST", side, bo.time, {
    sourceCandles: [bo.time, retest.time],
    supporting,
    conflicting,
    ageBars: ageBars(c5, bo.time),
    entryCondition: `Retest of broken level ${bo.level.toFixed(2)} holds`,
    invalidationCondition: inv ? `Break back through consolidation swing ${inv.price.toFixed(2)}` : "No structural invalidation available",
    entryAnchor: { price: bo.level, source: "Confirmed breakout boundary", timeframe: "5m" },
    structuralInvalidation: inv ? { price: inv.price, source: `5m swing ${swingType} inside prior range`, timeframe: "5m" } : null,
  });
}

export function detectLiquiditySweep(ctx: SetupContext): SetupCandidate | null {
  const { analysis: a } = ctx;
  const sweep = a.layers[1].data.liquidity5m.sweep;
  const c5 = a.data.timeframes["5m"].candles;
  if (!sweep || sweep.status !== "confirmed") return null;
  const side = sweep.direction;
  const bar = c5.find((c) => c.time === sweep.time);
  if (!bar) return null;
  const extreme = side === "bullish" ? bar.low : bar.high;
  const supporting = [`Swept ${sweep.poolSource} ${sweep.level.toFixed(2)} and re-entered`, `Rejection wick ${(sweep.rejectionWickRatio * 100).toFixed(0)}%`];
  const conflicting: string[] = [];
  const s5 = a.structure["5m"];
  if (s5.lastEvent && s5.lastEvent.direction === side && s5.lastEvent.time >= sweep.time) supporting.push(`5m ${s5.lastEvent.type} confirms after sweep`);
  else conflicting.push("No 5m structure confirmation after the sweep");
  htfEvidence(ctx, side, supporting, conflicting);
  return base(ctx, "LIQUIDITY_SWEEP", side, sweep.time, {
    sourceCandles: [sweep.time],
    supporting,
    conflicting,
    ageBars: ageBars(c5, sweep.time),
    entryCondition: `Price holds back inside ${sweep.level.toFixed(2)} after the sweep`,
    invalidationCondition: `Trade beyond sweep extreme ${extreme.toFixed(2)}`,
    entryAnchor: { price: sweep.level, source: "Swept liquidity level (re-entry)", timeframe: "5m" },
    structuralInvalidation: { price: extreme, source: "Sweep candle extreme", timeframe: "5m" },
  });
}

export function detectRangeRotation(ctx: SetupContext): SetupCandidate | null {
  const { analysis: a, cfg } = ctx;
  if (a.regime.regime !== "RANGING") return null;
  const s5 = a.structure["5m"];
  const sup = s5.nearestSupport;
  const res = s5.nearestResistance;
  const price = a.reference;
  if (!sup || !res || price === null) return null;
  const width = res.bottom - sup.top;
  if (width <= 0) return null;
  const pos = (price - sup.top) / width;
  const side: Side | null = pos <= cfg.setup.rangeEdgeFraction ? "bullish" : pos >= 1 - cfg.setup.rangeEdgeFraction ? "bearish" : null;
  if (!side) return null;
  const last5 = a.data.timeframes["5m"].candles.at(-1);
  const an = last5 ? anatomy(last5) : null;
  const rejected = an ? (side === "bullish" ? an.lowerWickRatio : an.upperWickRatio) >= 0.4 : false;
  const supporting = [`Ranging regime`, `Price at ${(pos * 100).toFixed(0)}% of 5m range`];
  const conflicting: string[] = [];
  if (rejected) supporting.push("5m rejection wick at boundary");
  else conflicting.push("No 5m rejection wick at boundary");
  htfEvidence(ctx, side, supporting, conflicting);
  const zone = side === "bullish" ? sup : res;
  return base(ctx, "RANGE_ROTATION", side, last5?.time ?? 0, {
    sourceCandles: last5 ? [last5.time] : [],
    supporting,
    conflicting,
    ageBars: 0,
    entryCondition: `Rejection at range ${side === "bullish" ? "support" : "resistance"}`,
    invalidationCondition: `Close beyond range ${side === "bullish" ? "support bottom" : "resistance top"}`,
    entryAnchor: { price: side === "bullish" ? sup.top : res.bottom, source: `5m range ${side === "bullish" ? "support" : "resistance"}`, timeframe: "5m" },
    structuralInvalidation: { price: side === "bullish" ? zone.bottom : zone.top, source: `5m ${zone.type} zone edge`, timeframe: "5m" },
  });
}

export function detectMomentumExpansion(ctx: SetupContext): SetupCandidate | null {
  const { analysis: a, cfg } = ctx;
  const d = a.layers[1].data.priceAction5m.displacement;
  const s15 = a.structure["15m"];
  const c5 = a.data.timeframes["5m"].candles;
  if (!d || d.bodyAtr < cfg.setup.minDisplacementBodyAtr) return null;
  if (s15.trend !== d.direction) return null;
  const bar = c5.find((c) => c.time === d.time);
  if (!bar) return null;
  const side = d.direction;
  const mid = (bar.open + bar.close) / 2;
  const supporting = [`5m displacement ${d.bodyAtr.toFixed(2)}× ATR`, `15m trend ${side}`];
  const conflicting: string[] = [];
  const rec = momentumRecovery(a, side);
  if (rec) supporting.push("1m continuation candle");
  else conflicting.push("1m candle not continuing");
  htfEvidence(ctx, side, supporting, conflicting);
  return base(ctx, "MOMENTUM_EXPANSION", side, d.time, {
    sourceCandles: [d.time],
    supporting,
    conflicting,
    ageBars: ageBars(c5, d.time),
    entryCondition: "Shallow retrace into the displacement body holds",
    invalidationCondition: `Trade beyond displacement candle ${side === "bullish" ? "low" : "high"}`,
    entryAnchor: { price: mid, source: "Displacement body midpoint", timeframe: "5m" },
    structuralInvalidation: { price: side === "bullish" ? bar.low : bar.high, source: `Displacement candle ${side === "bullish" ? "low" : "high"}`, timeframe: "5m" },
  });
}

const DETECTORS: Record<SetupFamily, (ctx: SetupContext) => SetupCandidate | null> = {
  TREND_CONTINUATION: detectTrendContinuation,
  BREAKOUT_RETEST: detectBreakoutRetest,
  LIQUIDITY_SWEEP: detectLiquiditySweep,
  RANGE_ROTATION: detectRangeRotation,
  MOMENTUM_EXPANSION: detectMomentumExpansion,
};

export interface SetupScan {
  candidates: SetupCandidate[];
  skipped: { family: SetupFamily; reason: string }[];
}

/** Evaluates every family independently; drops duplicates describing the same opportunity. */
export function detectSetups(ctx: SetupContext): SetupScan {
  const candidates: SetupCandidate[] = [];
  const skipped: SetupScan["skipped"] = [];
  for (const family of ctx.cfg.priority) {
    if (ctx.cfg.blockedRegimes[family].includes(ctx.analysis.regime.regime)) {
      skipped.push({ family, reason: `Regime ${ctx.analysis.regime.regime} not compatible` });
      continue;
    }
    const c = DETECTORS[family](ctx);
    if (!c) skipped.push({ family, reason: "Conditions not present" });
    else if (c.ageBars > ctx.cfg.setup.maxSetupAgeBars5m) skipped.push({ family, reason: `Setup expired (${c.ageBars} bars old)` });
    else candidates.push(c);
  }
  return { candidates, skipped };
}

export { opp };
