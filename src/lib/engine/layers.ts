import type { EngineConfig } from "./config";
import type { LiquidityAnalysis } from "./LiquidityEngine";
import { STRUCTURE_ROLE, type MultiTimeframeStructure } from "./MarketStructureEngine";
import type { MomentumAnalysis } from "./MomentumEngine";
import type { PriceActionAnalysis } from "./PriceActionEngine";
import { buildLayer, fx } from "./scoring";
import type { IndicatorSet } from "./TechnicalIndicatorEngine";
import type { TickAnalysis } from "./TickIntelligenceEngine";
import { TIMEFRAMES, type LayerOutput, type Observation, type Side, type Timeframe, type Vote } from "./types";

const sideVote = (s: Side): Vote => s;

/* Layer 1 — Market structure ------------------------------------------------ */

export function buildStructureLayer(structure: MultiTimeframeStructure, cfg: EngineConfig, nowMs: number): LayerOutput<MultiTimeframeStructure> {
  const obs: Observation[] = [];
  let availW = 0;
  let totalW = 0;
  for (const tf of [...TIMEFRAMES].reverse() as Timeframe[]) {
    const s = structure[tf];
    const w = cfg.structureWeights[tf];
    totalW += w;
    if (!s.available) continue;
    availW += w;
    const vote: Vote = s.trend === "bullish" ? "bullish" : s.trend === "bearish" ? "bearish" : "neutral";
    const ev = s.lastEvent;
    obs.push({
      id: `structure-${tf}`,
      label: `${tf} · ${STRUCTURE_ROLE[tf]}`,
      vote,
      weight: w,
      timeframe: tf,
      detail: ev ? `${s.trend} after ${ev.type} through ${fx(ev.price)}${s.labelTrend !== "unknown" ? ` · swings ${s.labelTrend}` : ""}` : `${s.trend} (swing labels only)`,
    });
  }
  for (const tf of ["15m", "5m"] as const) {
    const s = structure[tf];
    if (s.reversalCandidate && s.lastEvent) obs.push({ id: `choch-${tf}`, label: `${tf} change of character`, vote: sideVote(s.lastEvent.direction), weight: 1, timeframe: tf, detail: `Recent CHoCH ${s.lastEvent.direction} — structural reversal candidate` });
  }
  const core = structure["15m"].available || structure["5m"].available;
  const quality = totalW ? availW / totalW : 0;
  return buildLayer({
    id: 1,
    name: "Market structure",
    observations: obs,
    dataQuality: quality,
    status: !core ? "UNAVAILABLE" : quality < 1 ? "DEGRADED" : "VALID",
    statusReason: !core ? "15m and 5m structure unavailable" : quality < 1 ? `Missing: ${TIMEFRAMES.filter((t) => !structure[t].available).join(", ")}` : null,
    threshold: cfg.layerThreshold,
    method: "Weighted vote of per-timeframe structural trend (4h 3, 1h 2.5, 15m 2, 5m 1.5, 1m 1) plus recent CHoCH on 15m/5m",
    nowMs,
    data: structure,
  });
}

/* Layer 2 — Liquidity & price action --------------------------------------- */

export interface LiquidityLayerData {
  liquidity1m: LiquidityAnalysis;
  liquidity5m: LiquidityAnalysis;
  priceAction1m: PriceActionAnalysis;
  priceAction5m: PriceActionAnalysis;
}

export function buildLiquidityLayer(d: LiquidityLayerData, price: number | null, cfg: EngineConfig, nowMs: number): LayerOutput<LiquidityLayerData> {
  const obs: Observation[] = [];
  for (const liq of [d.liquidity1m, d.liquidity5m]) {
    if (!liq.available) continue;
    const s = liq.sweep;
    if (s) {
      obs.push({
        id: `sweep-${liq.timeframe}`,
        label: `${liq.timeframe} ${s.direction === "bullish" ? "sell-side" : "buy-side"} sweep (${s.status})`,
        vote: sideVote(s.direction),
        weight: s.status === "confirmed" ? 3 : 1.5,
        timeframe: liq.timeframe,
        detail: `Swept ${s.poolSource.replace("-", " ")} at ${fx(s.level)} by ${fx(s.penetration)}, rejection wick ${(s.rejectionWickRatio * 100).toFixed(0)}%`,
      });
    }
    const b = liq.breakouts.at(-1);
    if (b && b.kind !== "pending") {
      const vote: Vote = b.kind === "breakout" ? sideVote(b.direction) : b.direction === "bullish" ? "bearish" : "bullish";
      obs.push({ id: `breakout-${liq.timeframe}`, label: `${liq.timeframe} ${b.kind === "breakout" ? "held breakout" : "false breakout"}`, vote, weight: b.kind === "breakout" ? 1.5 : 2, timeframe: liq.timeframe, detail: `${b.direction} close through ${fx(b.level)} ${b.kind === "breakout" ? `held ${cfg.liquidity.breakoutHoldBars} bars` : "failed and closed back inside"}` });
    }
  }
  for (const pa of [d.priceAction1m, d.priceAction5m]) {
    if (!pa.available) continue;
    const g = pa.latestOpenFvg;
    if (g && price !== null) {
      const supportive = g.type === "bullish" ? price >= g.bottom : price <= g.top;
      obs.push({ id: `fvg-${pa.timeframe}`, label: `${pa.timeframe} ${g.type} FVG (${g.mitigation})`, vote: supportive ? sideVote(g.type) : "neutral", weight: 1, timeframe: pa.timeframe, detail: `${fx(g.bottom)}–${fx(g.top)}, size ${fx(g.size)}` });
    }
    const disp = pa.displacement;
    if (disp) obs.push({ id: `disp-${pa.timeframe}`, label: `${pa.timeframe} ${disp.direction} displacement`, vote: sideVote(disp.direction), weight: 2, timeframe: pa.timeframe, detail: `Body ${disp.bodyAtr.toFixed(2)}× ATR, ${(disp.bodyRatio * 100).toFixed(0)}% of range, ${disp.relativeRange.toFixed(1)}× avg range` });
    const pat = pa.patterns.at(-1);
    if (pat) obs.push({ id: `pattern-${pa.timeframe}`, label: `${pa.timeframe} ${pat.kind.replace("-", " ")}`, vote: sideVote(pat.direction), weight: 1, timeframe: pa.timeframe, detail: pat.detail });
  }
  if (d.liquidity1m.available && !obs.length) obs.push({ id: "liq-none", label: "No liquidity event", vote: "neutral", weight: 1, detail: `No sweep, breakout, open FVG, displacement or rejection pattern in the last ${cfg.liquidity.windowBars} bars` });
  const parts = [d.liquidity1m.available, d.liquidity5m.available, d.priceAction1m.available, d.priceAction5m.available];
  const quality = parts.filter(Boolean).length / parts.length;
  return buildLayer({
    id: 2,
    name: "Liquidity & price action",
    observations: obs,
    dataQuality: quality,
    status: !d.liquidity1m.available ? "UNAVAILABLE" : quality < 1 ? "DEGRADED" : "VALID",
    statusReason: !d.liquidity1m.available ? (d.liquidity1m.reason ?? "1m data unavailable") : quality < 1 ? "5m liquidity/price action unavailable" : null,
    threshold: cfg.layerThreshold,
    method: `Sweep-and-rejection (confirmed 3, candidate 1.5), false breakout 2, held breakout 1.5, displacement 2, open FVG 1, rejection pattern 1 — ${cfg.liquidity.windowBars}-bar rolling window`,
    nowMs,
    data: d,
  });
}

/* Layer 3 — Trend & indicator confluence ----------------------------------- */

export function buildIndicatorLayer(ind: IndicatorSet, cfg: EngineConfig, nowMs: number): LayerOutput<IndicatorSet> {
  const obs: Observation[] = ind.readings
    .filter((r) => r.valid && r.id !== "5m-atr14" && r.id !== "5m-bb")
    .map((r) => ({ id: r.id, label: `${r.timeframe} ${r.name}`, vote: r.vote, weight: cfg.indicatorWeights[r.timeframe], timeframe: r.timeframe, detail: `${r.display} — ${r.interpretation}` }));
  const scored = ind.readings.filter((r) => r.id !== "5m-atr14" && r.id !== "5m-bb");
  const quality = scored.length ? scored.filter((r) => r.valid).length / scored.length : 0;
  const core = ["1m", "5m", "15m"].every((tf) => scored.some((r) => r.timeframe === tf && r.valid));
  const missing = scored.filter((r) => !r.valid).map((r) => `${r.timeframe} ${r.name}`);
  return buildLayer({
    id: 3,
    name: "Trend & indicator confluence",
    observations: obs,
    dataQuality: quality,
    status: !core ? "UNAVAILABLE" : quality < 1 ? "DEGRADED" : "VALID",
    statusReason: !core ? "1m/5m/15m indicators not warmed up" : missing.length ? `Unavailable: ${missing.join(", ")}` : null,
    threshold: cfg.layerThreshold,
    method: "Each indicator votes only when its rule is met; weights by timeframe (1m 0.75, 5m 1, 15m 1.25, 1h/4h 1.5). Completed bars only.",
    nowMs,
    data: ind,
  });
}

/* Layer 4 — Momentum & tick intelligence ----------------------------------- */

export interface MomentumLayerData {
  momentum: MomentumAnalysis;
  ticks: TickAnalysis;
}

export function buildMomentumLayer(d: MomentumLayerData, cfg: EngineConfig, nowMs: number): LayerOutput<MomentumLayerData> {
  const m = d.momentum;
  const t = d.ticks;
  const obs: Observation[] = [];
  if (m.available) {
    if (m.volAdjustedMove !== null) {
      const big = Math.abs(m.volAdjustedMove) >= cfg.momentum.minVolAdjustedMove;
      obs.push({ id: "roc", label: `1m ${cfg.momentum.rocBars}-bar move`, vote: big ? (m.volAdjustedMove > 0 ? "bullish" : "bearish") : "neutral", weight: 1.5, timeframe: "1m", detail: `${fx(m.roc)} = ${m.volAdjustedMove.toFixed(2)}× ATR${big ? "" : ` (< ${cfg.momentum.minVolAdjustedMove}× — no vote)`}` });
    }
    if (m.acceleration !== null && m.roc !== null && m.roc !== 0) {
      const accelerating = Math.sign(m.acceleration) === Math.sign(m.roc);
      obs.push({ id: "accel", label: "Price acceleration", vote: accelerating ? (m.roc > 0 ? "bullish" : "bearish") : "neutral", weight: 1, timeframe: "1m", detail: `${fx(m.acceleration)} — ${accelerating ? "move accelerating" : "move decelerating"}` });
    }
    if (m.rsi7Slope !== null && m.rsi7 !== null) obs.push({ id: "rsi7-slope", label: "RSI 7 momentum (1m)", vote: m.rsi7Slope > 3 && m.rsi7 < 80 ? "bullish" : m.rsi7Slope < -3 && m.rsi7 > 20 ? "bearish" : "neutral", weight: 1, timeframe: "1m", detail: `${m.rsi7.toFixed(1)}, ${m.rsi7Slope >= 0 ? "+" : ""}${m.rsi7Slope.toFixed(1)} over ${cfg.momentum.rsiSlopeBars} bars` });
    if (m.rsi14m5Slope !== null && m.rsi14m5 !== null) obs.push({ id: "rsi14-slope", label: "RSI 14 momentum (5m)", vote: m.rsi14m5Slope > 2 && m.rsi14m5 < 80 ? "bullish" : m.rsi14m5Slope < -2 && m.rsi14m5 > 20 ? "bearish" : "neutral", weight: 1, timeframe: "5m", detail: `${m.rsi14m5.toFixed(1)}, ${m.rsi14m5Slope >= 0 ? "+" : ""}${m.rsi14m5Slope.toFixed(1)} over ${cfg.momentum.rsiSlopeBars} bars` });
    if (m.divergence) obs.push({ id: "divergence", label: `5m ${m.divergence.type} RSI divergence`, vote: m.divergence.type, weight: 1.5, timeframe: "5m", detail: `Price ${fx(m.divergence.priceFrom)} → ${fx(m.divergence.priceTo)}, RSI ${m.divergence.rsiFrom.toFixed(1)} → ${m.divergence.rsiTo.toFixed(1)}` });
  }
  if (t.available && t.latest) {
    const enough = t.directionalTicks >= cfg.tick.minDirectionalTicks;
    const imb = t.aggregateImbalance ?? 0;
    obs.push({ id: "tick-imbalance", label: `Tick imbalance (${(cfg.tick.windows * cfg.tick.windowMs) / 1000}s)`, vote: enough && imb >= cfg.tick.imbalanceThreshold ? "bullish" : enough && imb <= -cfg.tick.imbalanceThreshold ? "bearish" : "neutral", weight: 2, detail: enough ? `${(imb * 100).toFixed(0)}% over ${t.directionalTicks} price-changing ticks` : `Only ${t.directionalTicks} price-changing ticks — no vote` });
    obs.push({ id: "tick-latest", label: `Latest ${cfg.tick.windowMs / 1000}s window`, vote: t.latest.up + t.latest.down >= cfg.tick.minDirectionalTicks && Math.abs(t.latest.imbalance) >= cfg.tick.imbalanceThreshold ? (t.latest.imbalance > 0 ? "bullish" : "bearish") : "neutral", weight: 1, detail: `${t.latest.up} up / ${t.latest.down} down / ${t.latest.flat} flat · ${t.latest.velocity.toFixed(1)} changes/s` });
  }
  const available = m.available && t.available;
  return buildLayer({
    id: 4,
    name: "Momentum & tick intelligence",
    observations: obs,
    dataQuality: (m.available ? 0.5 : 0) + (t.available ? 0.5 : 0),
    status: available ? "VALID" : "UNAVAILABLE",
    statusReason: !t.available ? `tick data unavailable (${t.reason ?? "no ticks"})` : !m.available ? (m.reason ?? "momentum unavailable") : null,
    threshold: cfg.layerThreshold,
    method: `Volatility-adjusted move 1.5, acceleration 1, RSI slopes 1 each, 5m divergence 1.5, ${cfg.tick.windows}×${cfg.tick.windowMs / 1000}s tick imbalance 2, latest window 1`,
    nowMs,
    data: d,
  });
}
