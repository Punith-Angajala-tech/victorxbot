import type { EventRisk } from "../../intel/EventRiskService";
import type { MarketAnalysis } from "../SignalGenerationOrchestrator";
import type { ScalperConfig } from "./config";
import { checkOrdering } from "./ScalperPriceEngines";
import type { AlignmentReport, EvaluatedCandidate, GateCheck, QualityAssessment } from "./types";

export interface PriorScalperSignal { direction: "BUY" | "SELL"; createdAt: number; reference: number }

export interface GateInput {
  c: EvaluatedCandidate;
  analysis: MarketAnalysis;
  alignment: AlignmentReport;
  eventRisk: EventRisk | null;
  previous: PriorScalperSignal[];
  cfg: ScalperConfig;
  nowMs: number;
}

/**
 * Mandatory checks + analytical quality score. The score is a weighted evidence summary,
 * never a probability of winning. MTF agreement and layer agreement both read structure,
 * so layers contribute only their vote count (not their score) to limit double counting.
 */
export function evaluateGate({ c, analysis: a, alignment, eventRisk, previous, cfg, nowMs }: GateInput): QualityAssessment {
  const side = c.setup.side;
  const atr = a.indicators.atr5m ?? NaN;
  const checks: GateCheck[] = [];
  const add = (id: string, label: string, pass: boolean, critical: boolean, detail: string) => checks.push({ id, label, pass, critical, detail });

  add("data", "Data integrity", a.data.critical.length === 0 && a.data.insufficient.length === 0, true, a.data.critical.concat(a.data.insufficient.map((t) => `${t} insufficient`)).join("; ") || "No critical data issues");
  const age = a.data.feed.tickAgeMs;
  add("fresh", "Quote freshness", age !== null && age <= cfg.maxQuoteAgeMs, true, age === null ? "No quote" : `${(age / 1000).toFixed(1)}s old`);
  add("provenance", "Live provenance", a.data.timeframes["1m"].provenance === "live" && (a.data.timeframes["5m"].provenance === "live"), true, `1m ${a.data.timeframes["1m"].provenance}, 5m ${a.data.timeframes["5m"].provenance} — simulated data is never approved`);
  const atrRatio = a.regime.metrics.atrRatio;
  add("volatility", "Volatility range", atrRatio !== null && atrRatio >= cfg.atrRange.min && atrRatio <= cfg.atrRange.max, true, atrRatio === null ? "ATR ratio unavailable" : `ATR ratio ${atrRatio.toFixed(2)}`);
  add("regime", "Regime compatible", !cfg.blockedRegimes[c.setup.family].includes(a.regime.regime), true, a.regime.regime);
  const risk = eventRisk?.level ?? "UNKNOWN";
  add("event", "Economic event risk", !cfg.gate.blockedEventRisk.includes(risk), true, `Event risk ${risk}`);
  const agreeTf = side === "bullish" ? alignment.bullish : alignment.bearish;
  const opposeTf = side === "bullish" ? alignment.bearish : alignment.bullish;
  const countertrendOk = c.setup.family === "LIQUIDITY_SWEEP" && c.setup.supporting.some((s) => s.includes("confirms after sweep"));
  const fifteenOpposes = opposeTf.includes("15m");
  add("mtf", "Multi-timeframe agreement", agreeTf.length >= cfg.gate.minAgreeingTimeframes && (!fifteenOpposes || countertrendOk), true, `${agreeTf.length} agree (${agreeTf.join(", ") || "none"}), ${opposeTf.length} oppose (${opposeTf.join(", ") || "none"})`);
  const layerAgree = a.layers.filter((l) => l.direction === (side === "bullish" ? "BULLISH" : "BEARISH")).length;
  const layerOppose = a.layers.filter((l) => l.direction === (side === "bullish" ? "BEARISH" : "BULLISH")).length;
  const valid = a.layers.filter((l) => l.status !== "UNAVAILABLE").length;
  add("layers", "Four-layer direction", layerAgree >= 2 && layerOppose <= 1, true, `${layerAgree} agree, ${layerOppose} oppose of ${valid} valid`);
  add("entry", "Entry still valid", !!c.entry?.valid, true, c.entry?.reason ?? "Inside allowed deviation");
  add("stop", "Structural stop", !!c.stop?.valid, true, c.stop?.reason ?? `${c.stop?.structuralSource}`);
  add("targets", "TP1/TP2 validated", !!c.targets?.valid, true, c.targets?.reason ?? "Structural targets found");
  add("cost", "Cost-adjusted reward/risk", !!c.cost?.valid, true, c.cost?.reason ?? `Net ${c.cost?.netRewardRiskTp1?.toFixed(2)}R`);
  const ordering = c.entry && c.stop?.price != null && c.targets?.tp1 && c.targets.tp2 ? checkOrdering(side, c.entry, c.stop.price, c.targets.tp1.price, c.targets.tp2.price) : ["Levels incomplete"];
  add("math", "Mathematical verification", ordering.length === 0 && Number.isFinite(atr), true, ordering.join("; ") || "Levels ordered and finite");
  const dup = previous.find((p) => p.direction === (side === "bullish" ? "BUY" : "SELL") && nowMs - p.createdAt < cfg.duplicateWindowMs && Math.abs(p.reference - (a.reference ?? 0)) < 0.5 * atr);
  add("duplicate", "Not a duplicate", !dup, true, dup ? "Same direction and price within the duplicate window" : "No recent duplicate");

  const sup = c.setup.supporting.length;
  const con = c.setup.conflicting.length;
  const components = {
    setup: (sup / Math.max(1, sup + con)) * 100,
    timeframes: Math.max(0, (side === "bullish" ? alignment.agreement : -alignment.agreement)) * 100,
    layers: valid ? (layerAgree / valid) * 100 : 0,
    rewardRisk: Math.min(1, (c.cost?.netRewardRiskTp1 ?? 0) / 2) * 100,
    dataQuality: a.data.qualityScore,
  };
  const score = 0.25 * components.setup + 0.25 * components.timeframes + 0.2 * components.layers + 0.15 * components.rewardRisk + 0.15 * components.dataQuality;
  add("score", "Quality threshold", score >= cfg.gate.minQualityScore, true, `${score.toFixed(1)} / ${cfg.gate.minQualityScore} required`);
  const failures = checks.filter((k) => !k.pass && k.critical).map((k) => `${k.label}: ${k.detail}`);
  return { pass: failures.length === 0, score, components, checks, failures };
}
