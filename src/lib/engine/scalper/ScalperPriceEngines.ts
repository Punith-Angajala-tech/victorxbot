import type { LiquidityAnalysis } from "../LiquidityEngine";
import type { MultiTimeframeStructure } from "../MarketStructureEngine";
import type { ScalperConfig } from "./config";
import type { CostCalc, EntryCalc, SetupCandidate, StopCalc, TargetCalc, TargetSet } from "./types";

/**
 * Price-side convention (one convention everywhere): `reference` is the bid/ask mid.
 * BUY entries are evaluated at the ask, SELL entries at the bid. Costs = spread + 2 × slippage
 * assumption, subtracted from reward and added to risk. No broker fill or fee is assumed.
 */
export const COST_CONVENTION = "Mid reference; BUY at ask, SELL at bid; cost = spread + 2×slippage assumption deducted from reward and added to risk";

export interface Quote { reference: number; bid: number | null; ask: number | null; spread: number | null }

export function calculateEntry(setup: SetupCandidate, quote: Quote, atr: number, cfg: ScalperConfig): EntryCalc {
  const buy = setup.side === "bullish";
  const quoteSide = buy ? "ask" : "bid";
  const quotePrice = (buy ? quote.ask : quote.bid) ?? quote.reference;
  const half = (cfg.entry.zoneAtr * atr) / 2;
  const zoneLow = setup.entryAnchor.price - half;
  const zoneHigh = setup.entryAnchor.price + half;
  const maxDeviation = cfg.entry.maxDeviationAtr * atr;
  const deviation = quotePrice > zoneHigh ? quotePrice - zoneHigh : quotePrice < zoneLow ? zoneLow - quotePrice : 0;
  // Conservative analytical reference: never better than the current executable side.
  const preferred = buy ? Math.max(setup.entryAnchor.price, Math.min(quotePrice, zoneHigh)) : Math.min(setup.entryAnchor.price, Math.max(quotePrice, zoneLow));
  const inv = setup.structuralInvalidation?.price ?? null;
  let reason: string | null = null;
  if (setup.ageBars > cfg.setup.maxSetupAgeBars5m) reason = "Setup is stale";
  else if (inv !== null && (buy ? quotePrice <= inv : quotePrice >= inv)) reason = "Price already beyond the setup invalidation";
  else if (deviation > maxDeviation) reason = `Price ${deviation.toFixed(2)} away from the entry zone (max ${maxDeviation.toFixed(2)})`;
  return {
    valid: reason === null,
    reason,
    reference: quote.reference,
    quoteSide,
    quotePrice,
    zoneLow,
    zoneHigh,
    preferred,
    maxDeviation,
    deviation,
    confirmation: setup.entryCondition,
    invalidation: setup.invalidationCondition,
    derivation: `${setup.entryAnchor.source} ${setup.entryAnchor.price.toFixed(2)} ± ${cfg.entry.zoneAtr}×ATR/2 (ATR ${atr.toFixed(2)}); reference = ${buy ? "max" : "min"}(anchor, ${quoteSide} clamped to zone)`,
  };
}

export function calculateStop(setup: SetupCandidate, entry: EntryCalc, atr: number, spread: number, cfg: ScalperConfig, nowMs: number): StopCalc {
  const inv = setup.structuralInvalidation;
  const buy = setup.side === "bullish";
  const bufferMethod = `${cfg.stop.bufferAtr}×ATR + spread beyond structure`;
  const fail = (reason: string): StopCalc => ({ valid: false, reason, price: null, structuralSource: inv?.source ?? null, bufferMethod, atr, timeframe: inv?.timeframe ?? null, riskDistance: null, computedAt: nowMs });
  if (!inv) return fail("No structural invalidation available");
  const buffer = cfg.stop.bufferAtr * atr + spread;
  const price = buy ? inv.price - buffer : inv.price + buffer;
  const risk = buy ? entry.preferred - price : price - entry.preferred;
  if (buy ? price >= entry.zoneLow : price <= entry.zoneHigh) return fail("Invalidation lies inside the entry structure");
  if (risk < cfg.stop.minRiskAtr * atr) return fail(`Stop too tight (${(risk / atr).toFixed(2)}× ATR)`);
  if (risk > cfg.stop.maxRiskAtr * atr) return fail(`Stop too wide (${(risk / atr).toFixed(2)}× ATR)`);
  return { valid: true, reason: null, price, structuralSource: inv.source, bufferMethod, atr, timeframe: inv.timeframe, riskDistance: risk, computedAt: nowMs };
}

export function roundTripCost(spread: number, cfg: ScalperConfig): number {
  return spread + 2 * cfg.cost.slippageAssumption;
}

export function netRewardRisk(reward: number, risk: number, cost: number): number {
  return (reward - cost) / (risk + cost);
}

interface Level { price: number; basis: string }

export function targetLevels(side: SetupCandidate["side"], liquidity: LiquidityAnalysis[], structure: MultiTimeframeStructure): Level[] {
  const out: Level[] = [];
  for (const l of liquidity) for (const p of l.pools) if ((side === "bullish") === (p.side === "buy-side")) out.push({ price: p.price, basis: `${l.timeframe} ${p.source} liquidity` });
  for (const tf of ["5m", "15m", "1h"] as const) {
    for (const z of structure[tf].zones) {
      if (side === "bullish" && z.type === "resistance") out.push({ price: z.bottom, basis: `${tf} resistance zone` });
      if (side === "bearish" && z.type === "support") out.push({ price: z.top, basis: `${tf} support zone` });
    }
  }
  return out;
}

export function calculateTargets(side: SetupCandidate["side"], entry: number, risk: number, levels: Level[], atr: number, cost: number, cfg: ScalperConfig): TargetSet {
  const buy = side === "bullish";
  const ahead = levels
    .filter((l) => (buy ? l.price > entry : l.price < entry))
    .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
  const merged: Level[] = [];
  for (const l of ahead) if (!merged.some((m) => Math.abs(m.price - l.price) < 0.1 * atr)) merged.push(l);
  const make = (l: Level, kind: TargetCalc["kind"], minRR: number): TargetCalc => {
    const distance = Math.abs(l.price - entry);
    const rr = distance / risk;
    const net = netRewardRisk(distance, risk, cost);
    return { price: l.price, basis: l.basis, kind, distance, rewardRisk: rr, netRewardRisk: net, valid: rr >= minRR };
  };
  const tp1Level = merged.find((l) => Math.abs(l.price - entry) / risk >= cfg.targets.minTp1RR);
  if (!tp1Level) return { valid: false, reason: "No structural target with enough reward/risk", tp1: null, tp2: null };
  const tp1 = make(tp1Level, "structural", cfg.targets.minTp1RR);
  const tp2Level = merged.find((l) => (buy ? l.price > tp1.price + 0.1 * atr : l.price < tp1.price - 0.1 * atr) && Math.abs(l.price - entry) / risk >= cfg.targets.minTp2RR);
  if (tp2Level) return { valid: true, reason: null, tp1, tp2: make(tp2Level, "structural", cfg.targets.minTp2RR) };
  if (!cfg.targets.allowProjectedTargets) return { valid: false, reason: "No second structural target; projected targets are not validated", tp1, tp2: null };
  const projected = buy ? entry + cfg.targets.minTp2RR * risk : entry - cfg.targets.minTp2RR * risk;
  return { valid: true, reason: null, tp1, tp2: make({ price: projected, basis: `Projected ${cfg.targets.minTp2RR}R (not observed liquidity)` }, "projected", cfg.targets.minTp2RR) };
}

export function assessCost(spread: number | null, atr: number, entry: number, stop: StopCalc, tp1: TargetCalc | null, cfg: ScalperConfig): CostCalc {
  const slippage = cfg.cost.slippageAssumption;
  if (spread === null || !Number.isFinite(spread) || spread < 0) return { spread, spreadAtrRatio: null, slippage, roundTripCost: NaN, netRewardRiskTp1: null, valid: false, reason: "Spread unavailable", convention: COST_CONVENTION };
  const ratio = spread / atr;
  const cost = roundTripCost(spread, cfg);
  const net = tp1 && stop.riskDistance ? netRewardRisk(Math.abs(tp1.price - entry), stop.riskDistance, cost) : null;
  let reason: string | null = null;
  if (ratio > cfg.maxSpreadAtrRatio) reason = `Spread ${(ratio * 100).toFixed(0)}% of ATR exceeds ${(cfg.maxSpreadAtrRatio * 100).toFixed(0)}%`;
  else if (net === null || net < cfg.cost.minNetRewardRisk) reason = `Cost-adjusted reward/risk ${net?.toFixed(2) ?? "—"} below ${cfg.cost.minNetRewardRisk}`;
  return { spread, spreadAtrRatio: ratio, slippage, roundTripCost: cost, netRewardRiskTp1: net, valid: reason === null, reason, convention: COST_CONVENTION };
}

/** Ordering check: BUY SL < zoneLow ≤ preferred ≤ zoneHigh < TP1 < TP2 (mirrored for SELL). */
export function checkOrdering(side: SetupCandidate["side"], e: EntryCalc, sl: number, tp1: number, tp2: number): string[] {
  const issues: string[] = [];
  const all = [sl, e.zoneLow, e.zoneHigh, e.preferred, tp1, tp2];
  if (!all.every(Number.isFinite)) issues.push("Non-finite price level");
  if (!(e.zoneLow <= e.preferred + 1e-9 && e.preferred <= e.zoneHigh + 1e-9)) issues.push("Preferred entry outside zone");
  if (side === "bullish") {
    if (!(sl < e.zoneLow)) issues.push("SL not below entry zone");
    if (!(tp1 > e.zoneHigh)) issues.push("TP1 not above entry zone");
    if (!(tp2 > tp1)) issues.push("TP2 not beyond TP1");
  } else {
    if (!(sl > e.zoneHigh)) issues.push("SL not above entry zone");
    if (!(tp1 < e.zoneLow)) issues.push("TP1 not below entry zone");
    if (!(tp2 < tp1)) issues.push("TP2 not beyond TP1");
  }
  return issues;
}
