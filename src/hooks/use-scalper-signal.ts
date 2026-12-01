import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/use-auth";
import { publishAppEvent } from "@/lib/events/bus";
import { buildEngineInput } from "@/lib/engine/input";
import { completedOnly } from "@/lib/engine/timeframes";
import { runScalperScan, SCALPER_CONFIG, type ScalperSignal, type ScalperStage, type ScanResult } from "@/lib/engine/scalper";
import type { PriorScalperSignal } from "@/lib/engine/scalper";
import type { EngineInput, Timeframe, TimeframeInput } from "@/lib/engine/types";
import type { EventRisk } from "@/lib/intel/EventRiskService";
import { createSignalRecord } from "@/lib/orchestration/signals.functions";
import type { MarketFeedState } from "@/hooks/use-market-feed";

interface Options {
  feed: MarketFeedState | null;
  timeframes: Record<Timeframe, TimeframeInput> | null;
  eventRisk: EventRisk | null;
}

const STAGE_TOTAL = 15;

function lastCompleted1m(input: EngineInput): number | null {
  return completedOnly(input.timeframes["1m"].candles, "1m", input.nowMs).at(-1)?.time ?? null;
}

export function scalperRecord(signal: ScalperSignal, result: ScanResult) {
  return {
    idempotencyKey: `scalper:${signal.snapshotHash}:${signal.candidateId}`,
    instrument: signal.dataInstrument,
    dataInstrument: signal.dataInstrument,
    direction: signal.direction === "BUY" ? ("LONG" as const) : ("SHORT" as const),
    recommendedStatus: "CONDITIONALLY_APPROVED" as const,
    referencePrice: signal.reference,
    entryZone: { low: signal.entry.zoneLow, high: signal.entry.zoneHigh },
    targets: [signal.targets.tp1.price, signal.targets.tp2.price],
    invalidationLevel: signal.stop.price,
    analyticalScore: Math.max(0, Math.min(100, signal.quality.score)),
    validationStatus: "SCALPER_GATE_PASSED",
    validationReportId: null,
    source: signal.source.slice(0, 256),
    provenance: signal.provenance,
    analysisAt: new Date(signal.createdAt).toISOString(),
    timeframe: "scalper-1h/15m/5m/1m",
    marketRegime: (result.stages.find((s) => s.id === "conditions")?.summary.split(" · ")[0] ?? "UNKNOWN").slice(0, 64),
    strategyVersion: signal.strategyVersion,
    expiresAt: new Date(signal.expiresAt).toISOString(),
    payload: {
      mode: "SCALPER",
      engineValidation: "VALIDATED",
      snapshotHash: signal.snapshotHash,
      candidateId: signal.candidateId,
      family: signal.family,
      researchInstrument: "XAUUSD",
      dataInstrument: signal.dataInstrument,
      isProxy: signal.isProxy,
      entry: signal.entry,
      stop: signal.stop,
      targets: signal.targets,
      cost: signal.cost,
      quality: signal.quality,
      alignment: signal.alignment,
      analysisDurationMs: signal.analysisDurationMs,
      timings: result.timings,
      stages: result.stages,
    },
    marketDataRef: { instrument: signal.dataInstrument, source: signal.source, provenance: signal.provenance, bid: signal.bid, ask: signal.ask, spread: signal.spread, dataTimestamp: signal.dataTimestamp, snapshotHash: signal.snapshotHash },
    validationRef: { status: "SCALPER_GATE_PASSED", criticalChecks: signal.quality.checks.filter((c) => c.critical).map((c) => ({ id: c.id, status: c.pass ? "PASS" : "FAIL" })) },
  };
}

/** Scalper Mode's single Generate Signal action: real staged analysis, bounded rescans, honest results. */
export function useScalperSignal({ feed, timeframes, eventRisk }: Options) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const createFn = useServerFn(createSignalRecord);
  const feedRef = useRef(feed);
  const tfRef = useRef(timeframes);
  const riskRef = useRef(eventRisk);
  feedRef.current = feed;
  tfRef.current = timeframes;
  riskRef.current = eventRisk;
  const abortRef = useRef<AbortController | null>(null);
  const previousRef = useRef<PriorScalperSignal[]>([]);
  const [running, setRunning] = useState(false);
  const [stages, setStages] = useState<ScalperStage[]>([]);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "not-saved" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const currentInput = useCallback((): EngineInput | null => {
    const f = feedRef.current;
    const t = tfRef.current;
    return f && t ? buildEngineInput(f, t, Date.now()) : null;
  }, []);

  const generate = useCallback(async () => {
    if (abortRef.current) return; // duplicate-request prevention
    const input = currentInput();
    if (!input) { setError("Market data is still loading."); return; }
    const ac = new AbortController();
    abortRef.current = ac;
    const requestId = crypto.randomUUID();
    const key = `scalper:${requestId}`;
    setRunning(true); setStages([]); setResult(null); setError(null); setSaveState("idle");
    publishAppEvent({ key, type: "signal.scalper.started", category: "signal", source: "ScalperSignalOrchestrator", title: "Scalper analysis initialized", description: `${input.dataInstrument} · ${SCALPER_CONFIG.version}`, state: "started" });
    let index = 0;
    let scannedBar = lastCompleted1m(input);
    try {
      const r = await runScalperScan(input, {
        requestId,
        eventRisk: riskRef.current,
        previous: previousRef.current,
        signal: ac.signal,
        onStage: (s) => {
          index += 1;
          setStages((prev) => [...prev, s]);
          publishAppEvent({ key, type: `signal.scalper.stage.${s.id}`, category: "signal", source: "ScalperSignalOrchestrator", title: s.label, description: s.summary, state: s.status === "failed" ? "failed" : s.status === "warning" ? "warning" : s.status === "skipped" ? "info" : "progress", stage: { index: Math.min(index, STAGE_TOTAL), total: STAGE_TOTAL, label: s.label }, timestamp: s.completedAt, done: false });
        },
        nextInput: (afterHash, signal) => new Promise((resolve) => {
          const deadline = Date.now() + SCALPER_CONFIG.scan.maxDurationMs / (SCALPER_CONFIG.scan.maxRescans + 1);
          const timer = setInterval(() => {
            const next = currentInput();
            const bar = next ? lastCompleted1m(next) : null;
            if (signal?.aborted || Date.now() > deadline) { clearInterval(timer); resolve(null); return; }
            if (next && bar !== null && bar !== scannedBar) { scannedBar = bar; clearInterval(timer); resolve(next); }
          }, SCALPER_CONFIG.scan.pollMs);
          void afterHash;
        }),
      });
      setResult(r);
      if (r.signal) {
        const s = r.signal;
        previousRef.current = [...previousRef.current, { direction: s.direction, createdAt: s.createdAt, reference: s.reference }].slice(-20);
        publishAppEvent({ key, type: "signal.scalper.approved", category: "signal", source: "ScalperSignalOrchestrator", title: "Final candidate approved", description: `${s.direction} · ${s.family.replaceAll("_", " ").toLowerCase()} · quality ${s.quality.score.toFixed(0)}`, state: "progress", done: false });
        if (user) {
          setSaveState("saving");
          try {
            await createFn({ data: scalperRecord(s, r) });
            setSaveState("saved");
            void queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
            publishAppEvent({ key, type: "signal.scalper.saved", category: "signal", source: "ScalperSignalOrchestrator", title: "Signal saved", description: "Added to your signal history", state: "progress", done: false });
          } catch {
            setSaveState("failed");
            publishAppEvent({ key, type: "signal.scalper.save_failed", category: "signal", source: "ScalperSignalOrchestrator", title: "Signal not saved", description: "History could not be updated; the card is still shown", state: "warning", done: false });
          }
        } else setSaveState("not-saved");
        publishAppEvent({ key, type: "signal.scalper.delivered", category: "signal", source: "ScalperSignalOrchestrator", title: "Signal delivered", description: `${s.direction} card ready · ${(r.durationMs / 1000).toFixed(1)}s`, state: "completed" });
      } else {
        publishAppEvent({ key, type: `signal.scalper.${r.status}`, category: "signal", source: "ScalperSignalOrchestrator", title: r.status === "cancelled" ? "Analysis cancelled" : r.status === "unavailable" ? "Analysis unavailable" : "Scan completed", description: r.reason, state: r.status === "unavailable" ? "failed" : "info" });
      }
    } catch (e) {
      console.error("[scalper] analysis failed", e);
      setError("The analysis stopped unexpectedly. Try again when data refreshes.");
      publishAppEvent({ key, type: "signal.scalper.failed", category: "signal", source: "ScalperSignalOrchestrator", title: "Analysis interrupted", description: "Unexpected error during analysis", state: "failed" });
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }, [createFn, currentInput, queryClient, user]);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  return { running, stages, result, saveState, error, generate, cancel, signedIn: !!user };
}
