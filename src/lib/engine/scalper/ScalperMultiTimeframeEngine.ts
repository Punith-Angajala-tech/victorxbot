import type { MarketAnalysis } from "../SignalGenerationOrchestrator";
import type { Timeframe } from "../types";
import type { ScalperConfig } from "./config";
import type { AlignmentReport, TimeframeView } from "./types";

const ORDER: Timeframe[] = ["4h", "1h", "15m", "5m", "1m"];

/** Per-timeframe bias from existing structure + indicator outputs; missing data is reported, never filled. */
export function analyzeTimeframes(analysis: MarketAnalysis, cfg: ScalperConfig): AlignmentReport {
  const views: TimeframeView[] = ORDER.map((tf) => {
    const s = analysis.structure[tf];
    const q = analysis.data.timeframes[tf];
    if (!s.available || !q.sufficient) return { timeframe: tf, role: cfg.hierarchy[tf], bias: "missing", detail: s.reason ?? q.issues[0] ?? "Insufficient completed bars" };
    const votes = analysis.indicators.byTimeframe[tf].filter((r) => r.valid);
    const net = votes.reduce((n, r) => n + (r.vote === "bullish" ? 1 : r.vote === "bearish" ? -1 : 0), 0);
    const structureVote = s.trend === "bullish" ? 2 : s.trend === "bearish" ? -2 : 0;
    const total = structureVote + net;
    const bias = total >= 2 ? "bullish" : total <= -2 ? "bearish" : "neutral";
    const last = s.lastEvent ? `${s.lastEvent.type} ${s.lastEvent.direction}` : "no BOS/CHoCH";
    return { timeframe: tf, role: cfg.hierarchy[tf], bias, detail: `structure ${s.trend}, ${last}, indicators net ${net >= 0 ? "+" : ""}${net}` };
  });
  const pick = (b: TimeframeView["bias"]) => views.filter((v) => v.bias === b).map((v) => v.timeframe);
  const bullish = pick("bullish");
  const bearish = pick("bearish");
  const available = bullish.length + bearish.length + pick("neutral").length;
  return {
    views,
    bullish,
    bearish,
    neutral: pick("neutral"),
    missing: pick("missing"),
    conflicting: bullish.length && bearish.length ? (bullish.length >= bearish.length ? bearish : bullish) : [],
    agreement: available ? (bullish.length - bearish.length) / available : 0,
  };
}
