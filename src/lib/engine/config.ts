import type { LayerId, Timeframe } from "./types";

export const ENGINE_VERSION = "4.0.0";

export interface SessionWindow {
  id: string;
  label: string;
  /** IANA time zone the hours are expressed in, so DST is handled by the zone. */
  timeZone: string;
  startHour: number;
  endHour: number;
  liquidity: "low" | "moderate" | "high";
  /** Spread allowance relative to `maxSpread` for this session. Thinner sessions tolerate less. */
  spreadMultiplier: number;
}

/**
 * Central research configuration. Every threshold and weight here is an initial,
 * experimental parameter — none has been proven optimal.
 */
export interface EngineConfig {
  requiredTimeframes: Timeframe[];
  minBars: Record<Timeframe, number>;
  /** A timeframe is out of sync when its last completed bar closed more than this many intervals ago. */
  maxLagIntervals: number;
  maxTickAgeMs: number;
  /** Maximum bars per timeframe passed into pattern detectors (indicators use the full history). */
  patternBars: number;
  swing: Record<Timeframe, { lookback: number; minAtr: number }>;
  structureWeights: Record<Timeframe, number>;
  liquidity: { windowBars: number; equalTolAtr: number; minPenetrationAtr: number; minRejectionWickRatio: number; breakoutHoldBars: number };
  priceAction: {
    minFvgAtr: number;
    fvgLookbackBars: number;
    displacementBodyAtr: number;
    displacementBodyRatio: number;
    displacementLookback: number;
    pinWickBodyRatio: number;
    pinWickRangeRatio: number;
  };
  indicatorWeights: Record<Timeframe, number>;
  momentum: { rocBars: number; minVolAdjustedMove: number; rsiSlopeBars: number };
  tick: { windowMs: number; windows: number; minTicksPerWindow: number; minDirectionalTicks: number; imbalanceThreshold: number };
  /** |net| an observation set needs before a layer is called directional. */
  layerThreshold: number;
  weights: Record<LayerId, number>;
  decision: {
    minEvidenceScore: number;
    minAgreeingLayers: number;
    minValidLayers: number;
    maxCriticalFailures: number;
    maxOpposingLayers: number;
    maxOpposingScore: number;
  };
  session: {
    primary: { timeZone: string; startHour: number; endHour: number; label: string };
    sessions: SessionWindow[];
    requirePrimaryWindow: boolean;
    requireSpotMarketOpen: boolean;
    maxSpread: number;
    maxSpreadAtrRatio: number;
    minAtrRatio: number;
    maxAtrRatio: number;
    unusualRangeAtr: number;
    atrTimeframe: Timeframe;
  };
  regime: { timeframe: Timeframe; minBars: number; strongAdx: number; weakAdx: number; highVolAtrRatio: number; lowVolAtrRatio: number; rangingEfficiency: number; atrMedianBars: number };
  levels: {
    atrTimeframe: Timeframe;
    entryZoneAtr: number;
    invalidationBufferAtr: number;
    minRiskAtr: number;
    maxRiskAtr: number;
    fallbackRiskAtr: number;
    t1FallbackR: number;
    t2FallbackR: number;
    minRewardRisk: number;
  };
  validation: { duplicateWindowMs: number; duplicateAtr: number; blockedRegimes: string[] };
}

export const DEFAULT_CONFIG: EngineConfig = {
  requiredTimeframes: ["1m", "5m", "15m", "1h", "4h"],
  // EMA 200 on 1h/4h is treated as warmed up after 2 × 200 bars.
  minBars: { "1m": 120, "5m": 120, "15m": 120, "1h": 400, "4h": 400 },
  maxLagIntervals: 2,
  maxTickAgeMs: 5_000,
  patternBars: 300,
  swing: {
    "1m": { lookback: 2, minAtr: 0.5 },
    "5m": { lookback: 2, minAtr: 0.6 },
    "15m": { lookback: 3, minAtr: 0.75 },
    "1h": { lookback: 3, minAtr: 0.75 },
    "4h": { lookback: 3, minAtr: 0.75 },
  },
  structureWeights: { "4h": 3, "1h": 2.5, "15m": 2, "5m": 1.5, "1m": 1 },
  liquidity: { windowBars: 20, equalTolAtr: 0.1, minPenetrationAtr: 0.05, minRejectionWickRatio: 0.4, breakoutHoldBars: 3 },
  priceAction: {
    minFvgAtr: 0.1,
    fvgLookbackBars: 30,
    displacementBodyAtr: 1.5,
    displacementBodyRatio: 0.6,
    displacementLookback: 5,
    pinWickBodyRatio: 2,
    pinWickRangeRatio: 0.6,
  },
  indicatorWeights: { "1m": 0.75, "5m": 1, "15m": 1.25, "1h": 1.5, "4h": 1.5 },
  momentum: { rocBars: 5, minVolAdjustedMove: 0.5, rsiSlopeBars: 3 },
  tick: { windowMs: 5_000, windows: 6, minTicksPerWindow: 3, minDirectionalTicks: 3, imbalanceThreshold: 0.3 },
  layerThreshold: 0.2,
  weights: { 1: 0.25, 2: 0.3, 3: 0.25, 4: 0.2 },
  decision: { minEvidenceScore: 70, minAgreeingLayers: 3, minValidLayers: 3, maxCriticalFailures: 0, maxOpposingLayers: 0, maxOpposingScore: 15 },
  session: {
    primary: { timeZone: "Asia/Kolkata", startHour: 19, endHour: 22, label: "19:00–22:00 IST" },
    sessions: [
      { id: "asian", label: "Asian (Tokyo)", timeZone: "Asia/Tokyo", startHour: 9, endHour: 18, liquidity: "moderate", spreadMultiplier: 0.8 },
      { id: "london", label: "London", timeZone: "Europe/London", startHour: 8, endHour: 17, liquidity: "high", spreadMultiplier: 1 },
      { id: "newyork", label: "New York", timeZone: "America/New_York", startHour: 8, endHour: 17, liquidity: "high", spreadMultiplier: 1 },
    ],
    requirePrimaryWindow: false,
    requireSpotMarketOpen: true,
    maxSpread: 0.5,
    maxSpreadAtrRatio: 0.25,
    minAtrRatio: 0.6,
    maxAtrRatio: 2,
    unusualRangeAtr: 3,
    atrTimeframe: "5m",
  },
  regime: { timeframe: "15m", minBars: 100, strongAdx: 25, weakAdx: 20, highVolAtrRatio: 1.8, lowVolAtrRatio: 0.6, rangingEfficiency: 0.3, atrMedianBars: 100 },
  levels: {
    atrTimeframe: "5m",
    entryZoneAtr: 0.3,
    invalidationBufferAtr: 0.2,
    minRiskAtr: 0.5,
    maxRiskAtr: 3,
    fallbackRiskAtr: 1.5,
    t1FallbackR: 1.5,
    t2FallbackR: 2.5,
    minRewardRisk: 1,
  },
  validation: { duplicateWindowMs: 15 * 60_000, duplicateAtr: 0.5, blockedRegimes: ["HIGH VOLATILITY", "LOW VOLATILITY", "UNKNOWN"] },
};

type Overrides = { [K in keyof EngineConfig]?: EngineConfig[K] extends unknown[] ? EngineConfig[K] : EngineConfig[K] extends object ? Partial<EngineConfig[K]> : EngineConfig[K] };

/** Shallow-per-section merge so callers can adjust single thresholds. */
export function resolveConfig(overrides: Overrides = {}): EngineConfig {
  const out = { ...DEFAULT_CONFIG } as Record<string, unknown>;
  for (const [k, v] of Object.entries(overrides)) {
    const base = (DEFAULT_CONFIG as unknown as Record<string, unknown>)[k];
    out[k] = v && typeof v === "object" && !Array.isArray(v) && base && typeof base === "object" ? { ...(base as object), ...(v as object) } : v;
  }
  return out as unknown as EngineConfig;
}
export type ConfigOverrides = Overrides;
