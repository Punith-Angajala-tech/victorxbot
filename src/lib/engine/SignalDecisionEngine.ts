import type { EngineConfig } from "./config";
import type { MarketAnalysis } from "./SignalGenerationOrchestrator";

export type SignalOutcome = "LONG" | "SHORT" | "NO TRADE";

export interface DecisionCondition {
  id: "data-integrity" | "history" | "regime" | "layers" | "evidence" | "agreement" | "conflict" | "filters";
  label: string;
  ok: boolean;
  detail: string;
}

export interface Decision {
  outcome: SignalOutcome;
  /** Direction the evidence leaned, even when no signal was issued. */
  candidate: "LONG" | "SHORT" | null;
  conditions: DecisionCondition[];
  failed: DecisionCondition[];
}

/** All eight conditions must hold; otherwise NO TRADE. A user click never forces a direction. */
export function decideSignal(a: MarketAnalysis, cfg: EngineConfig): Decision {
  const d = cfg.decision;
  const c = a.confluence;
  const candidate = c.dominant === "bullish" ? "LONG" : c.dominant === "bearish" ? "SHORT" : null;
  const domScore = c.dominant === "bullish" ? c.bullishScore : c.dominant === "bearish" ? c.bearishScore : 0;
  const oppScore = c.dominant === "bullish" ? c.bearishScore : c.dominant === "bearish" ? c.bullishScore : 0;
  const crit = a.data.critical;
  const blockedFilters = a.session.checks.filter((x) => x.blocking && !x.ok);
  const conditions: DecisionCondition[] = [
    { id: "data-integrity", label: "Market data passes validation", ok: crit.length <= d.maxCriticalFailures, detail: crit.length ? crit.join("; ") : "No critical data-integrity failures" },
    { id: "history", label: "Sufficient completed history", ok: a.data.insufficient.length === 0, detail: a.data.insufficient.length ? a.data.insufficient.map((tf) => `${tf} ${a.data.timeframes[tf].candles.length}/${a.data.timeframes[tf].minBars}`).join(", ") : "All required timeframes warmed up" },
    { id: "regime", label: "Market regime identifiable", ok: a.regime.regime !== "UNKNOWN", detail: `${a.regime.regime} — ${a.regime.reason}` },
    { id: "layers", label: "Required layers valid", ok: c.validLayers >= d.minValidLayers, detail: `${c.validLayers}/4 valid (need ${d.minValidLayers})${a.layers.filter((l) => l.status === "UNAVAILABLE").map((l) => ` · L${l.id} ${l.statusReason}`).join("")}` },
    { id: "evidence", label: "Directional evidence ≥ threshold", ok: candidate !== null && domScore >= d.minEvidenceScore, detail: `${candidate ? `${candidate === "LONG" ? "Bullish" : "Bearish"} ${domScore.toFixed(1)}` : "No dominant side"} (need ${d.minEvidenceScore})` },
    { id: "agreement", label: "Layer agreement", ok: c.agreeing >= d.minAgreeingLayers, detail: `${c.agreeing} of ${c.validLayers} valid layers agree (need ${d.minAgreeingLayers})` },
    { id: "conflict", label: "Conflicting evidence within limits", ok: c.opposing <= d.maxOpposingLayers && oppScore <= d.maxOpposingScore, detail: `${c.opposing} opposing layer${c.opposing === 1 ? "" : "s"} (max ${d.maxOpposingLayers}), opposing score ${oppScore.toFixed(1)} (max ${d.maxOpposingScore})` },
    { id: "filters", label: "Spread, volatility & session filters", ok: blockedFilters.length === 0, detail: blockedFilters.length ? blockedFilters.map((f) => `${f.label}: ${f.detail}`).join("; ") : `Passed · ${a.session.label}` },
  ];
  const failed = conditions.filter((x) => !x.ok);
  return { outcome: failed.length === 0 && candidate ? candidate : "NO TRADE", candidate, conditions, failed };
}
