import { DEFAULT_CONFIG, type EngineConfig } from "../config";
import type { Timeframe } from "../types";

export const SCALPER_VERSION = "scalper-1.0.0";

export type SetupFamily = "TREND_CONTINUATION" | "BREAKOUT_RETEST" | "LIQUIDITY_SWEEP" | "RANGE_ROTATION" | "MOMENTUM_EXPANSION";
export const SETUP_FAMILIES: readonly SetupFamily[] = ["TREND_CONTINUATION", "BREAKOUT_RETEST", "LIQUIDITY_SWEEP", "RANGE_ROTATION", "MOMENTUM_EXPANSION"];

type DeepPartial<T> = { [K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Immutable deep merge: arrays and primitives replace, plain objects merge recursively. Never mutates inputs. */
export function deepMerge<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (patch === undefined) return structuredClone(base);
  if (base === null || typeof base !== "object" || Array.isArray(base)) return (patch as T) ?? base;
  const out: Record<string, unknown> = {};
  const b = base as Record<string, unknown>;
  const p = patch as Record<string, unknown>;
  for (const key of new Set([...Object.keys(b), ...Object.keys(p)])) {
    const bv = b[key];
    const pv = p[key];
    if (pv === undefined) out[key] = structuredClone(bv);
    else if (pv && typeof pv === "object" && !Array.isArray(pv) && bv && typeof bv === "object" && !Array.isArray(bv)) out[key] = deepMerge(bv, pv as DeepPartial<typeof bv>);
    else out[key] = Array.isArray(pv) ? [...pv] : pv;
  }
  return out as T;
}

/**
 * Scalper research configuration. Starting values are taken from the existing research
 * parameters and are experimental — none has been proven optimal for scalping.
 */
export interface ScalperConfig {
  version: string;
  /** Engine overrides applied on top of DEFAULT_CONFIG (deep, immutable). 4H is context only. */
  engine: DeepPartial<EngineConfig>;
  hierarchy: Record<Timeframe, string>;
  maxSpreadAtrRatio: number;
  maxQuoteAgeMs: number;
  atrRange: { min: number; max: number };
  blockedRegimes: Record<SetupFamily, string[]>;
  setup: {
    maxSetupAgeBars5m: number;
    pullbackTolAtr: number;
    retestTolAtr: number;
    minDisplacementBodyAtr: number;
    rangeEdgeFraction: number;
  };
  entry: { zoneAtr: number; maxDeviationAtr: number };
  stop: { bufferAtr: number; minRiskAtr: number; maxRiskAtr: number };
  targets: { minTp1RR: number; minTp2RR: number; allowProjectedTargets: boolean };
  cost: { slippageAssumption: number; minNetRewardRisk: number };
  gate: { minQualityScore: number; minAgreeingTimeframes: number; blockedEventRisk: string[] };
  duplicateWindowMs: number;
  validityMs: number;
  priority: SetupFamily[];
  scan: { maxRescans: number; maxDurationMs: number; pollMs: number };
}

export const SCALPER_CONFIG: Readonly<ScalperConfig> = Object.freeze({
  version: SCALPER_VERSION,
  engine: {
    requiredTimeframes: ["1m", "5m", "15m", "1h"],
    minBars: { "1m": 120, "5m": 120, "15m": 120, "1h": 210, "4h": 0 },
  },
  hierarchy: { "4h": "Higher-timeframe context", "1h": "Broader direction", "15m": "Bias and structure", "5m": "Setup and confirmation", "1m": "Entry zone" },
  maxSpreadAtrRatio: 0.2,
  maxQuoteAgeMs: 5_000,
  atrRange: { min: 0.6, max: 2 },
  blockedRegimes: {
    TREND_CONTINUATION: ["RANGING", "HIGH VOLATILITY", "LOW VOLATILITY", "UNKNOWN"],
    BREAKOUT_RETEST: ["HIGH VOLATILITY", "LOW VOLATILITY", "UNKNOWN"],
    LIQUIDITY_SWEEP: ["HIGH VOLATILITY", "UNKNOWN"],
    RANGE_ROTATION: ["STRONG UPTREND", "STRONG DOWNTREND", "HIGH VOLATILITY", "UNKNOWN"],
    MOMENTUM_EXPANSION: ["RANGING", "LOW VOLATILITY", "UNKNOWN"],
  },
  setup: { maxSetupAgeBars5m: 6, pullbackTolAtr: 0.4, retestTolAtr: 0.3, minDisplacementBodyAtr: 1.5, rangeEdgeFraction: 0.25 },
  entry: { zoneAtr: 0.25, maxDeviationAtr: 0.5 },
  stop: { bufferAtr: 0.2, minRiskAtr: 0.5, maxRiskAtr: 2.5 },
  targets: { minTp1RR: 1, minTp2RR: 1.5, allowProjectedTargets: false },
  cost: { slippageAssumption: 0.05, minNetRewardRisk: 1 },
  gate: { minQualityScore: 65, minAgreeingTimeframes: 2, blockedEventRisk: ["HIGH", "EXTREME"] },
  duplicateWindowMs: 15 * 60_000,
  validityMs: 15 * 60_000,
  priority: ["LIQUIDITY_SWEEP", "BREAKOUT_RETEST", "TREND_CONTINUATION", "MOMENTUM_EXPANSION", "RANGE_ROTATION"],
  scan: { maxRescans: 2, maxDurationMs: 150_000, pollMs: 2_000 },
}) as ScalperConfig;

/** Engine configuration used by Scalper Mode — a new object; DEFAULT_CONFIG is never mutated. */
export function scalperEngineConfig(cfg: ScalperConfig = SCALPER_CONFIG): EngineConfig {
  return deepMerge(DEFAULT_CONFIG, cfg.engine);
}

export function resolveScalperConfig(patch?: DeepPartial<ScalperConfig>): ScalperConfig {
  return deepMerge(SCALPER_CONFIG as ScalperConfig, patch);
}
