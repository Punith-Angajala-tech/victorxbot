import type { EngineConfig } from "./config";
import type { LevelSet } from "./PriceLevelCalculationService";
import type { Decision } from "./SignalDecisionEngine";
import type { MarketAnalysis } from "./SignalGenerationOrchestrator";

export type ValidationStatus = "VALIDATED" | "REJECTED" | "INSUFFICIENT DATA" | "CONFLICTING EVIDENCE";

export interface ValidationCheck {
  id: "directional" | "multi-timeframe" | "price-levels" | "regime" | "freshness" | "spread-volatility" | "duplication" | "contradiction";
  label: string;
  /** null = not applicable (no candidate direction). */
  ok: boolean | null;
  detail: string;
}

export interface PriorSignal {
  id: string;
  signal: "LONG" | "SHORT" | "NO TRADE";
  createdAt: number;
  snapshotHash: string;
  reference: number | null;
}

export interface ValidationResult {
  status: ValidationStatus;
  checks: ValidationCheck[];
  explanation: string;
}

/** Independent re-check of a candidate direction. Runs on NO TRADE too, to classify why. */
export function validateSignal(p: { analysis: MarketAnalysis; decision: Decision; levels: LevelSet | null; previous: PriorSignal[]; snapshotHash: string; cfg: EngineConfig }): ValidationResult {
  const { analysis: a, decision, levels, previous, snapshotHash, cfg } = p;
  const cand = decision.candidate;
  const side = cand === "LONG" ? "bullish" : cand === "SHORT" ? "bearish" : null;
  const opp = side === "bullish" ? "bearish" : side === "bearish" ? "bullish" : null;
  const c = a.confluence;
  const na = (label: ValidationCheck["label"], id: ValidationCheck["id"]): ValidationCheck => ({ id, label, ok: null, detail: "No candidate direction" });

  const htf = (["4h", "1h", "15m"] as const).filter((tf) => a.structure[tf].available && a.structure[tf].trend === opp);
  const htfEma = a.indicators.readings.filter((r) => (r.timeframe === "1h" || r.timeframe === "4h") && r.valid && r.vote === opp);
  const regime = a.regime.regime;
  const againstTrend = (side === "bullish" && regime === "STRONG DOWNTREND") || (side === "bearish" && regime === "STRONG UPTREND");
  const required = cfg.requiredTimeframes.map((tf) => a.data.timeframes[tf]);
  const unsynced = required.filter((q) => q.candles.length && !q.synchronized).map((q) => q.timeframe);
  const svChecks = a.session.checks.filter((x) => ["spread", "spread-atr", "volatility-band", "unusual-volatility"].includes(x.id));
  const svFail = svChecks.filter((x) => !x.ok);
  const atrRef = levels?.atr ?? a.indicators.atr5m;
  const dup = cand
    ? previous.find(
        (s) =>
          s.snapshotHash === snapshotHash ||
          (s.signal === cand && a.computedAt - s.createdAt <= cfg.validation.duplicateWindowMs && s.reference !== null && a.reference !== null && atrRef !== null && Math.abs(s.reference - a.reference) <= cfg.validation.duplicateAtr * atrRef),
      )
    : undefined;
  const scores = [c.bullishScore, c.bearishScore, c.netScore];

  const checks: ValidationCheck[] = [
    side
      ? { id: "directional", label: "Directional consistency", ok: c.opposing === 0 && (side === "bullish" ? c.bullishScore > c.bearishScore : c.bearishScore > c.bullishScore), detail: `${c.agreeing} agreeing, ${c.opposing} opposing layers; bull ${c.bullishScore.toFixed(1)} / bear ${c.bearishScore.toFixed(1)}` }
      : na("Directional consistency", "directional"),
    side
      ? { id: "multi-timeframe", label: "Multi-timeframe alignment", ok: htf.length === 0 && htfEma.length === 0, detail: htf.length || htfEma.length ? `Opposed by ${[...htf.map((tf) => `${tf} structure`), ...htfEma.map((r) => `${r.timeframe} EMA 50/200`)].join(", ")}` : "No higher-timeframe structure or EMA opposes the direction" }
      : na("Multi-timeframe alignment", "multi-timeframe"),
    side && levels
      ? { id: "price-levels", label: "Price-level consistency", ok: levels.available, detail: levels.available ? `Ordered levels, R:R ${levels.riskReward?.toFixed(2)}` : (levels.reason ?? "Levels unavailable") }
      : na("Price-level consistency", "price-levels"),
    { id: "regime", label: "Regime suitability", ok: !cfg.validation.blockedRegimes.includes(regime) && !againstTrend, detail: cfg.validation.blockedRegimes.includes(regime) ? `${regime} is excluded for signals` : againstTrend ? `${cand} against a ${regime}` : `${regime} permits analysis` },
    { id: "freshness", label: "Data freshness", ok: a.data.feed.fresh && unsynced.length === 0, detail: !a.data.feed.fresh ? "Tick feed not fresh" : unsynced.length ? `Out of sync: ${unsynced.join(", ")}` : "Ticks fresh, all timeframes synchronised" },
    { id: "spread-volatility", label: "Spread & volatility", ok: svFail.length === 0, detail: svFail.length ? svFail.map((x) => `${x.label}: ${x.detail}`).join("; ") : "Within limits" },
    cand
      ? { id: "duplication", label: "Signal duplication", ok: !dup, detail: dup ? `Duplicates ${dup.id}${dup.snapshotHash === snapshotHash ? " (identical data snapshot)" : ` (same direction within ${cfg.validation.duplicateWindowMs / 60_000} min and ${cfg.validation.duplicateAtr}× ATR)`}` : "No recent equivalent signal" }
      : na("Signal duplication", "duplication"),
    { id: "contradiction", label: "Output integrity", ok: scores.every(Number.isFinite) && !(c.bullishScore >= cfg.decision.minEvidenceScore && c.bearishScore >= cfg.decision.minEvidenceScore), detail: scores.every(Number.isFinite) ? "Scores finite and non-contradictory" : "Non-finite score" },
  ];

  let status: ValidationStatus;
  if (decision.outcome === "NO TRADE") {
    const f = new Set(decision.failed.map((x) => x.id));
    if (f.has("history") || f.has("layers") || f.has("regime")) status = "INSUFFICIENT DATA";
    else if (f.has("conflict") || (f.has("agreement") && c.opposing > 0)) status = "CONFLICTING EVIDENCE";
    else status = "REJECTED";
  } else {
    const failed = checks.filter((x) => x.ok === false);
    if (failed.length === 0) status = "VALIDATED";
    else if (failed.some((x) => x.id === "directional" || x.id === "multi-timeframe")) status = "CONFLICTING EVIDENCE";
    else status = "REJECTED";
  }
  const failedChecks = checks.filter((x) => x.ok === false);
  const explanation =
    status === "VALIDATED"
      ? "All independent checks passed."
      : decision.outcome === "NO TRADE"
        ? `No signal: ${decision.failed.map((x) => x.label.toLowerCase()).join(", ")} not met.`
        : `Candidate ${decision.outcome} withdrawn: ${failedChecks.map((x) => x.label.toLowerCase()).join(", ")} failed.`;
  return { status, checks, explanation };
}
