import type { EventRisk } from "../../intel/EventRiskService";
import { computeConfluence } from "../ConfluenceEngine";
import { buildDataReport } from "../DataValidationService";
import { buildIndicatorLayer, buildLiquidityLayer, buildMomentumLayer, buildStructureLayer, type LiquidityLayerData, type MomentumLayerData } from "../layers";
import { analyzeLiquidity } from "../LiquidityEngine";
import { detectRegime } from "../MarketRegimeService";
import { analyzeStructure } from "../MarketStructureEngine";
import { analyzeMomentum } from "../MomentumEngine";
import { analyzePriceAction } from "../PriceActionEngine";
import { fnv1a } from "../scoring";
import { evaluateSessionFilter } from "../SessionFilterService";
import { buildSnapshot, type MarketAnalysis } from "../SignalGenerationOrchestrator";
import { computeIndicators } from "../TechnicalIndicatorEngine";
import { analyzeTicks } from "../TickIntelligenceEngine";
import type { EngineInput } from "../types";
import { SCALPER_CONFIG, scalperEngineConfig, type ScalperConfig } from "./config";
import { analyzeTimeframes } from "./ScalperMultiTimeframeEngine";
import { assessCost, calculateEntry, calculateStop, calculateTargets, roundTripCost, targetLevels } from "./ScalperPriceEngines";
import { evaluateGate, type PriorScalperSignal } from "./ScalperQualityGate";
import { detectSetups } from "./ScalperSetupEngine";
import { toDirection, type EvaluatedCandidate, type ScalperSignal, type ScalperStage, type ScalperStageId } from "./types";

export const STAGE_LABELS: Record<ScalperStageId, string> = {
  init: "Scalper analysis initialized",
  "market-data": "Market data validated",
  conditions: "Market regime identified",
  mtf: "Multi-timeframe analysis",
  layer1: "Layer 1 · structure",
  layer2: "Layer 2 · liquidity & price action",
  layer3: "Layer 3 · indicators",
  layer4: "Layer 4 · momentum & ticks",
  setups: "Setup candidates evaluated",
  levels: "Entry, SL and TP calculated",
  cost: "Cost assessment",
  quant: "Quantitative checks",
  math: "Mathematical verification",
  gate: "Quality gate",
  final: "Final candidate",
};

export interface ScanOptions {
  requestId: string;
  cfg?: ScalperConfig;
  eventRisk: EventRisk | null;
  previous: PriorScalperSignal[];
  /** Called as each stage really finishes. */
  onStage?: (stage: ScalperStage) => void;
  signal?: AbortSignal;
  /** Resolves with a newer input once a new completed 1M bar exists, or null when none arrived in time. */
  nextInput?: (afterHash: string, signal?: AbortSignal) => Promise<EngineInput | null>;
  clock?: () => number;
  /** Yields to the event loop between stages so the UI can render real progress. */
  yieldFn?: () => Promise<void>;
}

export interface ScanResult {
  requestId: string;
  status: "approved" | "no-qualified-setup" | "unavailable" | "cancelled";
  signal: ScalperSignal | null;
  candidates: EvaluatedCandidate[];
  stages: ScalperStage[];
  scans: number;
  reason: string;
  snapshotHash: string | null;
  durationMs: number;
  timings: Record<string, number>;
}

class Cancelled extends Error {}

export async function runScalperScan(initial: EngineInput, opts: ScanOptions): Promise<ScanResult> {
  const cfg = opts.cfg ?? SCALPER_CONFIG;
  const ecfg = scalperEngineConfig(cfg);
  const clock = opts.clock ?? (() => Date.now());
  const yieldFn = opts.yieldFn ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
  const t0 = clock();
  const stages: ScalperStage[] = [];
  const timings: Record<string, number> = {};
  let scan = 1;

  const stage = async <T>(id: ScalperStageId, fn: () => { value: T; status?: ScalperStage["status"]; summary: string }): Promise<T> => {
    if (opts.signal?.aborted) throw new Cancelled();
    const startedAt = clock();
    const r = fn();
    const completedAt = clock();
    const s: ScalperStage = { id, label: STAGE_LABELS[id], status: r.status ?? "completed", summary: r.summary, startedAt, completedAt, durationMs: completedAt - startedAt, scan };
    stages.push(s);
    timings[id] = (timings[id] ?? 0) + s.durationMs;
    opts.onStage?.(s);
    await yieldFn();
    return r.value;
  };

  const finish = (status: ScanResult["status"], reason: string, signal: ScalperSignal | null, candidates: EvaluatedCandidate[], hash: string | null): ScanResult => ({
    requestId: opts.requestId, status, signal, candidates, stages, scans: scan, reason, snapshotHash: hash, durationMs: clock() - t0, timings,
  });

  let input: EngineInput | null = initial;
  let lastCandidates: EvaluatedCandidate[] = [];
  let lastHash: string | null = null;
  let lastReason = "No validated setup qualified in this scan.";
  try {
    await stage("init", () => ({ value: null, summary: `Request ${opts.requestId} · ${cfg.version}` }));
    while (input) {
      const inp: EngineInput = input;
      const nowMs = inp.nowMs;
      const data = await stage("market-data", () => {
        const d = buildDataReport(inp, ecfg);
        const bad = d.critical.length > 0 || d.insufficient.length > 0;
        return { value: d, status: bad ? "failed" : "completed", summary: bad ? [...d.critical, ...d.insufficient.map((t) => `${t}: not enough completed bars`)].join("; ") : `${inp.dataInstrument} · ${inp.provenance} · quality ${d.qualityScore.toFixed(0)}/100` };
      });
      const snapshot = buildSnapshot(inp, data, ecfg);
      const hash = fnv1a(JSON.stringify(snapshot));
      lastHash = hash;
      if (data.critical.length || data.insufficient.length) {
        lastReason = "Market data is not good enough for Scalper analysis right now.";
        await stage("final", () => ({ value: null, status: "failed", summary: lastReason }));
        return finish("unavailable", lastReason, null, [], hash);
      }
      const q = data.timeframes;
      const structure = analyzeStructure(q, ecfg);
      const regime = await stage("conditions", () => {
        const r = detectRegime(q[ecfg.regime.timeframe], structure[ecfg.regime.timeframe], ecfg, nowMs);
        return { value: r, summary: `${r.regime} · volatility ${r.volatility ?? "unknown"} · event risk ${opts.eventRisk?.level ?? "UNKNOWN"}` };
      });
      const indicators = computeIndicators(q, ecfg);
      const reference = data.feed.reference;
      const liq: LiquidityLayerData = { liquidity1m: analyzeLiquidity(q["1m"], ecfg), liquidity5m: analyzeLiquidity(q["5m"], ecfg), priceAction1m: analyzePriceAction(q["1m"], ecfg), priceAction5m: analyzePriceAction(q["5m"], ecfg) };
      const l1 = await stage("layer1", () => { const l = buildStructureLayer(structure, ecfg, nowMs); return { value: l, status: l.status === "UNAVAILABLE" ? "warning" : "completed", summary: `${l.direction} · ${l.summary}` }; });
      const l2 = await stage("layer2", () => { const l = buildLiquidityLayer(liq, reference, ecfg, nowMs); return { value: l, status: l.status === "UNAVAILABLE" ? "warning" : "completed", summary: `${l.direction} · ${l.summary}` }; });
      const l3 = await stage("layer3", () => { const l = buildIndicatorLayer(indicators, ecfg, nowMs); return { value: l, status: l.status === "UNAVAILABLE" ? "warning" : "completed", summary: `${l.direction} · ${l.summary}` }; });
      const l4 = await stage("layer4", () => {
        const mom: MomentumLayerData = { momentum: analyzeMomentum(q["1m"], q["5m"], ecfg), ticks: analyzeTicks(inp.ticks, nowMs, data.feed.tickAgeMs, ecfg) };
        const l = buildMomentumLayer(mom, ecfg, nowMs);
        return { value: l, status: l.status === "UNAVAILABLE" ? "warning" : "completed", summary: `${l.direction} · ${l.summary} (quote-change ticks, not trade prints)` };
      });
      const layers: MarketAnalysis["layers"] = [l1, l2, l3, l4];
      const analysis: MarketAnalysis = { computedAt: nowMs, reference, data, structure, regime, indicators, session: evaluateSessionFilter(nowMs, data, ecfg), layers, confluence: computeConfluence(layers, ecfg) };
      const alignment = await stage("mtf", () => {
        const a = analyzeTimeframes(analysis, cfg);
        return { value: a, summary: `bullish ${a.bullish.join(",") || "—"} · bearish ${a.bearish.join(",") || "—"} · missing ${a.missing.join(",") || "—"}` };
      });
      const liquidity15m = analyzeLiquidity(q["15m"], ecfg);
      const scanRes = await stage("setups", () => {
        const s = detectSetups({ analysis, alignment, liquidity15m, cfg });
        return { value: s, status: s.candidates.length ? "completed" : "warning", summary: s.candidates.length ? `${s.candidates.length} candidate(s): ${s.candidates.map((c) => `${c.family} ${toDirection(c.side)}`).join(", ")}` : "No setup family qualified" };
      });
      const atr = indicators.atr5m;
      const spread = data.feed.spread;
      const tick = inp.lastTick;
      const evaluated: EvaluatedCandidate[] = await stage("levels", () => {
        const out = scanRes.candidates.map((setup): EvaluatedCandidate => {
          if (atr === null || reference === null || spread === null) return { setup, entry: null, stop: null, targets: null, cost: null, quality: null, rejectedReason: "ATR, quote or spread unavailable" };
          const entry = calculateEntry(setup, { reference, bid: tick?.bid ?? null, ask: tick?.ask ?? null, spread }, atr, cfg);
          const stop = calculateStop(setup, entry, atr, spread, cfg, nowMs);
          const targets = stop.valid && stop.riskDistance ? calculateTargets(setup.side, entry.preferred, stop.riskDistance, targetLevels(setup.side, [liq.liquidity5m, liquidity15m], structure), atr, roundTripCost(spread, cfg), cfg) : null;
          const rejectedReason = !entry.valid ? entry.reason : !stop.valid ? stop.reason : targets && !targets.valid ? targets.reason : null;
          return { setup, entry, stop, targets, cost: null, quality: null, rejectedReason };
        });
        return { value: out, status: out.some((c) => !c.rejectedReason) ? "completed" : out.length ? "warning" : "skipped", summary: out.length ? out.map((c) => `${c.setup.family}: ${c.rejectedReason ?? "levels valid"}`).join(" · ") : "No candidates to price" };
      });
      await stage("cost", () => {
        for (const c of evaluated) if (c.entry && c.stop?.valid && atr !== null) {
          c.cost = assessCost(spread, atr, c.entry.preferred, c.stop, c.targets?.tp1 ?? null, cfg);
          if (!c.rejectedReason && !c.cost.valid) c.rejectedReason = c.cost.reason;
        }
        const ok = evaluated.filter((c) => c.cost?.valid).length;
        return { value: null, status: evaluated.length && !ok ? "warning" : evaluated.length ? "completed" : "skipped", summary: `${ok} of ${evaluated.length} pass cost assumptions (spread ${spread?.toFixed(3) ?? "—"}, slippage ${cfg.cost.slippageAssumption})` };
      });
      await stage("quant", () => ({ value: null, status: "warning", summary: "No validated Scalper research model — research evidence does not influence this decision" }));
      await stage("math", () => {
        for (const c of evaluated) c.quality = evaluateGate({ c, analysis, alignment, eventRisk: opts.eventRisk, previous: opts.previous, cfg, nowMs });
        const bad = evaluated.filter((c) => c.quality && !c.quality.checks.find((k) => k.id === "math")?.pass).length;
        return { value: null, status: bad && bad === evaluated.length ? "warning" : evaluated.length ? "completed" : "skipped", summary: evaluated.length ? `${evaluated.length - bad} of ${evaluated.length} candidates with consistent levels` : "Nothing to verify" };
      });
      const passed = await stage("gate", () => {
        for (const c of evaluated) if (!c.rejectedReason && c.quality && !c.quality.pass) c.rejectedReason = c.quality.failures[0] ?? "Quality gate failed";
        const p = evaluated.filter((c) => c.quality?.pass).sort((a, b) => (b.quality!.score - a.quality!.score) || cfg.priority.indexOf(a.setup.family) - cfg.priority.indexOf(b.setup.family));
        return { value: p, status: p.length ? "completed" : "warning", summary: p.length ? `${p.length} passed; strongest ${p[0]!.setup.family} ${p[0]!.quality!.score.toFixed(1)}` : evaluated.length ? `All rejected: ${evaluated.map((c) => c.rejectedReason).join(" · ")}` : "No candidate to gate" };
      });
      lastCandidates = evaluated;
      const best = passed[0];
      if (best && best.entry && best.stop && best.targets?.tp1 && best.targets.tp2 && best.cost && best.quality && reference !== null) {
        const signal: ScalperSignal = {
          id: `VXS-${nowMs.toString(36).toUpperCase()}-${hash.slice(0, 4).toUpperCase()}`,
          mode: "SCALPER",
          strategyVersion: cfg.version,
          candidateId: best.setup.candidateId,
          direction: toDirection(best.setup.side),
          family: best.setup.family,
          researchInstrument: "XAUUSD",
          dataInstrument: inp.dataInstrument,
          isProxy: inp.dataInstrument !== "XAUUSD",
          provenance: inp.provenance,
          source: inp.source,
          snapshotHash: hash,
          reference,
          bid: tick?.bid ?? null,
          ask: tick?.ask ?? null,
          spread,
          entry: best.entry,
          stop: best.stop,
          targets: { tp1: best.targets.tp1, tp2: best.targets.tp2 },
          cost: best.cost,
          quality: best.quality,
          alignment,
          layers: layers.map((l) => ({ name: l.name, direction: l.direction, summary: l.summary })),
          setup: best.setup,
          dataTimestamp: tick?.time ?? nowMs,
          createdAt: nowMs,
          expiresAt: nowMs + cfg.validityMs,
          analysisDurationMs: clock() - t0,
        };
        await stage("final", () => ({ value: null, summary: `${signal.direction} ${signal.family} approved · quality ${signal.quality.score.toFixed(1)}` }));
        return finish("approved", "Validated setup approved.", { ...signal, analysisDurationMs: clock() - t0 }, evaluated, hash);
      }
      lastReason = evaluated.length ? "Candidates were found but none passed every check." : "No setup family qualified on the current completed bars.";
      // Bounded rescan: only when a newer completed bar arrives, never over an unchanged snapshot.
      if (!opts.nextInput || scan > cfg.scan.maxRescans || clock() - t0 >= cfg.scan.maxDurationMs) break;
      await stage("final", () => ({ value: null, status: "warning", summary: `${lastReason} Waiting for the next completed 1M bar (scan ${scan}/${cfg.scan.maxRescans + 1}).` }));
      const next = await opts.nextInput(hash, opts.signal);
      if (opts.signal?.aborted) throw new Cancelled();
      if (!next) break;
      input = next;
      scan += 1;
    }
    await stage("final", () => ({ value: null, status: "warning", summary: lastReason }));
    return finish("no-qualified-setup", lastReason, null, lastCandidates, lastHash);
  } catch (e) {
    if (e instanceof Cancelled) return finish("cancelled", "Analysis cancelled.", null, lastCandidates, lastHash);
    throw e;
  }
}
