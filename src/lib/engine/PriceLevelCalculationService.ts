import type { EngineConfig } from "./config";
import type { LiquidityAnalysis } from "./LiquidityEngine";
import type { MultiTimeframeStructure } from "./MarketStructureEngine";
import { r2 } from "./scoring";
import type { Side } from "./types";

export interface PriceLevel {
  price: number;
  method: string;
}

export interface LevelSet {
  available: boolean;
  reason: string | null;
  direction: Side;
  reference: number | null;
  entryZone: { low: number; high: number } | null;
  entryMid: number | null;
  target1: PriceLevel | null;
  target2: PriceLevel | null;
  invalidation: PriceLevel | null;
  risk: number | null;
  riskReward: number | null;
  atr: number | null;
  consistency: { ok: boolean; issues: string[] };
  notes: string[];
}

export interface LevelInput {
  direction: Side;
  reference: number | null;
  atr: number | null;
  structure: MultiTimeframeStructure;
  liquidity: LiquidityAnalysis[];
}

/** Structural ordering and R:R checks. Any failure marks the set unusable. */
export function checkLevelConsistency(l: Pick<LevelSet, "direction" | "entryZone" | "target1" | "target2" | "invalidation" | "riskReward">, minRR: number): string[] {
  const issues: string[] = [];
  const e = l.entryZone;
  if (!e || !l.target1 || !l.target2 || !l.invalidation) return ["Incomplete level set"];
  const vals = [e.low, e.high, l.target1.price, l.target2.price, l.invalidation.price];
  if (!vals.every((v) => Number.isFinite(v) && v > 0)) issues.push("Non-finite or non-positive level");
  if (e.low > e.high) issues.push("Entry zone inverted");
  if (l.direction === "bullish") {
    if (!(l.invalidation.price < e.low)) issues.push("Invalidation not below the entry zone");
    if (!(l.target1.price > e.high)) issues.push("Target 1 not above the entry zone");
    if (!(l.target2.price > l.target1.price)) issues.push("Target 2 not beyond Target 1");
  } else {
    if (!(l.invalidation.price > e.high)) issues.push("Invalidation not above the entry zone");
    if (!(l.target1.price < e.low)) issues.push("Target 1 not below the entry zone");
    if (!(l.target2.price < l.target1.price)) issues.push("Target 2 not beyond Target 1");
  }
  if (l.riskReward === null || !(l.riskReward >= minRR)) issues.push(`Risk-to-reward ${l.riskReward?.toFixed(2) ?? "—"} below ${minRR}`);
  return issues;
}

/**
 * Analytical reference levels — never executable orders. Entry zone is a band around the
 * validated reference price; invalidation sits beyond the nearest structural swing (ATR fallback);
 * targets use opposing liquidity pools, else R-multiples of the measured risk.
 */
export function calculateLevels(input: LevelInput, cfg: EngineConfig): LevelSet {
  const L = cfg.levels;
  const { direction: dir, reference: ref, atr: a } = input;
  const empty: LevelSet = { available: false, reason: null, direction: dir, reference: ref, entryZone: null, entryMid: null, target1: null, target2: null, invalidation: null, risk: null, riskReward: null, atr: a, consistency: { ok: false, issues: [] }, notes: [] };
  if (ref === null || !Number.isFinite(ref)) return { ...empty, reason: "No validated reference price" };
  if (a === null || !(a > 0)) return { ...empty, reason: `${L.atrTimeframe} ATR unavailable` };
  const sign = dir === "bullish" ? 1 : -1;
  const notes: string[] = [];

  const entryZone = dir === "bullish" ? { low: r2(ref - L.entryZoneAtr * a), high: r2(ref) } : { low: r2(ref), high: r2(ref + L.entryZoneAtr * a) };
  const entryMid = (entryZone.low + entryZone.high) / 2;
  notes.push(`Entry zone: reference ${ref.toFixed(2)} ${dir === "bullish" ? "−" : "+"} ${L.entryZoneAtr}× ATR(${L.atrTimeframe}) ${a.toFixed(2)}.`);

  // Invalidation beyond the nearest protective swing within [minRiskAtr, maxRiskAtr].
  const swings = (["5m", "15m"] as const).flatMap((tf) => input.structure[tf].swings.map((s) => ({ ...s, tf })));
  const edge = dir === "bullish" ? entryZone.low : entryZone.high;
  const protective = swings
    .filter((s) => (dir === "bullish" ? s.type === "low" && s.price < edge : s.type === "high" && s.price > edge))
    .map((s) => ({ s, level: s.price - sign * L.invalidationBufferAtr * a }))
    .filter(({ level }) => {
      const dist = Math.abs(entryMid - level);
      return dist >= L.minRiskAtr * a && dist <= L.maxRiskAtr * a;
    })
    .sort((x, y) => Math.abs(entryMid - x.level) - Math.abs(entryMid - y.level));
  const pick = protective[0];
  const invalidation: PriceLevel = pick
    ? { price: r2(pick.level), method: `Beyond ${pick.s.tf} swing ${pick.s.type} ${pick.s.price.toFixed(2)} + ${L.invalidationBufferAtr}× ATR buffer` }
    : { price: r2(entryMid - sign * L.fallbackRiskAtr * a), method: `No swing within ${L.minRiskAtr}–${L.maxRiskAtr}× ATR — ${L.fallbackRiskAtr}× ATR from entry mid` };
  const risk = Math.abs(entryMid - invalidation.price);

  // Targets: opposing liquidity at ≥ 1R, else R-multiples.
  const pools = input.liquidity
    .flatMap((l) => (l.available ? l.pools : []))
    .filter((p) => (dir === "bullish" ? p.side === "buy-side" && p.price > entryZone.high : p.side === "sell-side" && p.price < entryZone.low))
    .map((p) => ({ p, dist: Math.abs(p.price - entryMid) }))
    .filter(({ dist }) => dist >= risk)
    .sort((x, y) => x.dist - y.dist);
  const t1Pool = pools[0];
  const target1: PriceLevel = t1Pool
    ? { price: r2(t1Pool.p.price), method: `${t1Pool.p.timeframe} ${t1Pool.p.source.replace("-", " ")} liquidity (${(t1Pool.dist / risk).toFixed(2)}R)` }
    : { price: r2(entryMid + sign * L.t1FallbackR * risk), method: `${L.t1FallbackR}R projection (no liquidity pool ≥ 1R)` };
  const t1Dist = Math.abs(target1.price - entryMid);
  const t2Pool = pools.find(({ dist }) => dist >= t1Dist + 0.5 * risk);
  const target2: PriceLevel = t2Pool
    ? { price: r2(t2Pool.p.price), method: `${t2Pool.p.timeframe} ${t2Pool.p.source.replace("-", " ")} liquidity (${(t2Pool.dist / risk).toFixed(2)}R)` }
    : { price: r2(entryMid + sign * Math.max(L.t2FallbackR * risk, t1Dist + risk)), method: `${Math.max(L.t2FallbackR, t1Dist / risk + 1).toFixed(1)}R projection` };
  const riskReward = risk > 0 ? t1Dist / risk : null;
  notes.push(`Risk = |entry mid − invalidation| = ${risk.toFixed(2)}. R:R uses Target 1.`);

  const partial = { direction: dir, entryZone, target1, target2, invalidation, riskReward };
  const issues = checkLevelConsistency(partial, L.minRewardRisk);
  return { ...empty, ...partial, available: issues.length === 0, reason: issues.length ? issues.join("; ") : null, entryMid: r2(entryMid), risk: r2(risk), consistency: { ok: issues.length === 0, issues }, notes };
}
