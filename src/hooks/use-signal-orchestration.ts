import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { publishSignalRunEvent, publishSignalStages } from "@/lib/events/signal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { buildDataReport } from "@/lib/engine/DataValidationService";
import { DEFAULT_CONFIG, ENGINE_VERSION } from "@/lib/engine/config";
import { buildEngineInput } from "@/lib/engine/input";
import { fnv1a } from "@/lib/engine/scoring";
import type { SignalAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import type { PriorSignal } from "@/lib/engine/SignalValidationEngine";
import type { EngineInput, Timeframe, TimeframeInput } from "@/lib/engine/types";
import type { EventRisk } from "@/lib/intel/EventRiskService";
import type { ResearchEvidence } from "@/lib/quant/integration";
import { buildMarketSnapshotKey, buildSignalDedupeKey } from "@/lib/orchestration/deduplication";
import { evaluateSignalMonitor, marketStructureSignature } from "@/lib/orchestration/monitoring";
import { feedAlertTransition } from "@/lib/orchestration/notifications";
import {
  beginPipelineExecution,
  createSignalNotification,
  createSignalRecord,
  finishPipelineExecution,
  getSchedulerSettings,
  listSignalRecords,
  recordScheduleRun,
  recordSignalMonitoringUpdate,
  saveMonitoringSnapshot,
  saveSchedulerSettings,
  transitionSignalRecord,
  updateSchedulerProgress,
} from "@/lib/orchestration/signals.functions";
import { DEFAULT_SCHEDULER_SETTINGS, evaluateSchedule, getSessionWindow } from "@/lib/orchestration/scheduler";
import { runSignalPipeline, type SignalPipelineResult } from "@/lib/orchestration/pipeline";
import type { MonitorDecision, SchedulerSettings } from "@/lib/orchestration/types";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import type { HealthState } from "@/lib/health";
import type { Tables, Json } from "@/integrations/supabase/types";

type SignalRecord = Tables<"signal_records">;

interface OrchestrationOptions {
  feed: MarketFeedState | null;
  timeframes: Record<Timeframe, TimeframeInput> | null;
  now: number | null;
  eventRisk: EventRisk | null;
  researchEvidence: ResearchEvidence | null;
  currentRegime: string | null;
  currentVolatility: string | null;
  currentStructure: string | null;
}

function asObject(value: Json): Record<string, Json | undefined> | null {
  if (value === null || Array.isArray(value) || typeof value !== "object") return null;
  return value;
}

function numericTargets(value: Json): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry));
}

function entryZone(value: Json | null): { low: number; high: number } | null {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const low = value["low"];
  const high = value["high"];
  return typeof low === "number" && typeof high === "number" ? { low, high } : null;
}

function snapshotIdentity(engineInput: EngineInput, sessionKey: string) {
  const quality = buildDataReport(engineInput, DEFAULT_CONFIG);
  const timeframes = Object.fromEntries(
    (Object.keys(quality.timeframes) as Timeframe[]).map((timeframe) => {
      const last = quality.timeframes[timeframe].candles.at(-1);
      return [timeframe, { last: last?.time ?? null, lastClose: last?.close ?? null }];
    }),
  ) as Record<Timeframe, { last: number | null; lastClose: number | null }>;
  const configHash = fnv1a(JSON.stringify(DEFAULT_CONFIG));
  const identity = { instrument: engineInput.dataInstrument, configHash, sessionKey, timeframes };
  const marketKey = buildMarketSnapshotKey(identity);
  const candidateKeys = (["LONG", "SHORT", "NO TRADE"] as const).map((direction) => buildSignalDedupeKey({ ...identity, direction }));
  return { quality, timeframes, configHash, marketKey, candidateKeys };
}

function priorSignals(rows: SignalRecord[]): PriorSignal[] {
  return rows.map((row) => {
    const payload = asObject(row.payload);
    const hash = payload?.["snapshotHash"];
    return {
      id: row.id,
      signal: row.direction as PriorSignal["signal"],
      createdAt: Date.parse(row.analysis_at),
      snapshotHash: typeof hash === "string" ? hash : row.dedupe_key,
      reference: row.reference_price,
    };
  });
}

function stagePayload(result: SignalPipelineResult, nowMs: number, sessionEndAt: number, eventRisk: EventRisk | null) {
  const signal = result.signal;
  const report = result.validationReport;
  if (!signal || !report || !result.recommendedStatus) return null;
  const levels = signal.levels;
  const targets = [levels?.target1?.price, levels?.target2?.price].filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const regime = signal.analysis.regime;
  return {
    idempotencyKey: result.dedupeKey,
    instrument: signal.dataInstrument,
    dataInstrument: signal.dataInstrument,
    direction: signal.signal,
    recommendedStatus: result.recommendedStatus,
    referencePrice: signal.analysis.reference,
    entryZone: levels?.entryZone ? { low: levels.entryZone.low, high: levels.entryZone.high } : null,
    targets,
    invalidationLevel: levels?.invalidation?.price ?? null,
    analyticalScore: signal.evidenceScore,
    validationStatus: report.status,
    validationReportId: report.validationId,
    source: signal.source,
    provenance: signal.provenance,
    analysisAt: new Date(signal.createdAt).toISOString(),
    timeframe: "multi-timeframe",
    marketRegime: regime.regime,
    strategyVersion: signal.engineVersion,
    expiresAt: new Date(Math.max(nowMs + 60_000, sessionEndAt)).toISOString(),
    payload: {
      snapshotHash: signal.snapshotHash,
      researchInstrument: "XAUUSD",
      dataInstrument: signal.dataInstrument,
      engineValidation: signal.validation.status,
      engineValidationChecks: signal.validation.checks,
      marketStructure: marketStructureSignature(signal.analysis.structure),
      eventRisk: eventRisk?.level ?? null,
      independentReport: { reportHash: report.reportHash, status: report.status, qualityStatus: report.qualityStatus, ruleSetVersion: report.ruleSetVersion, reasons: report.reasons, warnings: report.warnings },
      layerAgreement: signal.layerAgreement,
      dataQualityScore: signal.dataQualityScore,
      regime: { name: regime.regime, timeframe: regime.timeframe, volatility: regime.volatility, reason: regime.reason },
      levels,
      stages: result.stages,
    },
    marketDataRef: {
      receivedAt: signal.snapshot.nowMs,
      instrument: signal.dataInstrument,
      source: signal.source,
      provenance: signal.provenance,
      referencePrice: signal.analysis.reference,
      snapshotHash: signal.snapshotHash,
      completedBars: signal.snapshot.timeframes,
    },
    validationRef: {
      reportId: report.validationId,
      reportHash: report.reportHash,
      status: report.status,
      qualityStatus: report.qualityStatus,
      engineStatus: signal.validation.status,
      criticalChecks: report.checks.filter((check) => check.critical).map((check) => ({ id: check.id, status: check.status })),
    },
  };
}

function dependenciesFromStages(result: SignalPipelineResult): Record<string, "ready" | "degraded" | "unavailable"> {
  return result.stages.reduce<Record<string, "ready" | "degraded" | "unavailable">>((status, stage) => {
    status[stage.id] = stage.status === "completed" ? "ready" : stage.status === "warning" ? "degraded" : "unavailable";
    return status;
  }, {});
}

export function useSignalOrchestration(options: OrchestrationOptions) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const readSignals = useServerFn(listSignalRecords);
  const readSettings = useServerFn(getSchedulerSettings);
  const saveSettingsFn = useServerFn(saveSchedulerSettings);
  const beginFn = useServerFn(beginPipelineExecution);
  const finishFn = useServerFn(finishPipelineExecution);
  const createSignalFn = useServerFn(createSignalRecord);
  const transitionFn = useServerFn(transitionSignalRecord);
  const notifyFn = useServerFn(createSignalNotification);
  const recordRunFn = useServerFn(recordScheduleRun);
  const progressFn = useServerFn(updateSchedulerProgress);
  const monitoringUpdateFn = useServerFn(recordSignalMonitoringUpdate);
  const monitoringSnapshotFn = useServerFn(saveMonitoringSnapshot);
  const [realtimeState, setRealtimeState] = useState<"connecting" | "connected" | "degraded" | "offline">("offline");
  const historyQuery = useQuery({
    queryKey: ["signal-history", user?.id],
    queryFn: () => readSignals(),
    enabled: user !== null,
    staleTime: 20_000,
    refetchOnWindowFocus: true,
    refetchInterval: realtimeState === "connected" ? false : 30_000,
  });
  const settingsQuery = useQuery({
    queryKey: ["scheduler-settings", user?.id],
    queryFn: () => readSettings(),
    enabled: user !== null,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    refetchInterval: realtimeState === "connected" ? false : 60_000,
  });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SignalPipelineResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recentAnalyses, setRecentAnalyses] = useState<SignalAnalysis[]>([]);
  const runningRef = useRef(false);
  const lastAutoSnapshot = useRef<string | null>(null);
  const monitorSeen = useRef(new Map<string, string>());
  const monitorEvents = useRef(new Set<string>());
  const feedAvailability = useRef<{ userId: string; healthy: boolean; everHealthy: boolean } | null>(null);
  const notifiedMarketEvents = useRef(new Set<string>());

  const settings = useMemo<SchedulerSettings | null>(() => settingsQuery.data ? {
    enabled: settingsQuery.data.enabled,
    notificationsEnabled: settingsQuery.data.notificationsEnabled,
    intervalSeconds: settingsQuery.data.intervalSeconds,
    cooldownSeconds: settingsQuery.data.cooldownSeconds,
    sessionStartMinute: settingsQuery.data.sessionStartMinute,
    sessionEndMinute: settingsQuery.data.sessionEndMinute,
    timeZone: settingsQuery.data.timeZone,
    outsideSessionPolicy: settingsQuery.data.outsideSessionPolicy,
  } : null, [settingsQuery.data]);

  const engineInput = useMemo(() => {
    if (!options.feed || !options.timeframes || options.now === null) return null;
    return buildEngineInput(options.feed, options.timeframes, options.now);
  }, [options.feed, options.timeframes, options.now]);
  const window = useMemo(() => {
    if (options.now === null) return null;
    try {
      return getSessionWindow(options.now, settings ?? DEFAULT_SCHEDULER_SETTINGS);
    } catch {
      return getSessionWindow(options.now, DEFAULT_SCHEDULER_SETTINGS);
    }
  }, [options.now, settings]);
  const identity = useMemo(() => {
    if (!engineInput || !window) return null;
    return snapshotIdentity(engineInput, window.sessionKey);
  }, [engineInput, window]);
  const existingSignalForSnapshot = useMemo(() => {
    if (!identity) return false;
    return historyQuery.data?.signals.some((row) => identity.candidateKeys.includes(row.dedupe_key)) ?? false;
  }, [historyQuery.data?.signals, identity]);

  const scheduleDecision = useMemo(() => {
    if (!settings || options.now === null || !identity || !window) {
      return { shouldRun: false, status: "paused" as const, reason: user ? "Waiting for scheduler settings and market data." : "Sign in to enable account-backed scheduling.", nextAt: window?.startAt ?? null, cooldownRemainingMs: 0, missedIntervals: 0 };
    }
    return evaluateSchedule({
      nowMs: options.now,
      settings,
      lastAnalysisAt: settingsQuery.data?.lastAnalysisAt ? Date.parse(settingsQuery.data.lastAnalysisAt) : null,
      lastSnapshotKey: existingSignalForSnapshot || lastAutoSnapshot.current === identity.marketKey ? identity.marketKey : null,
      currentSnapshotKey: identity.marketKey,
      feedReady: identity.quality.critical.length === 0 && identity.quality.insufficient.length === 0,
      running,
      eventRisk: options.eventRisk?.level ?? "UNKNOWN",
    });
  }, [settings, options.now, identity, window, user, settingsQuery.data?.lastAnalysisAt, existingSignalForSnapshot, running, options.eventRisk?.level]);

  const saveSettings = useCallback(async (next: SchedulerSettings) => {
    await saveSettingsFn({ data: next });
    await settingsQuery.refetch();
  }, [saveSettingsFn, settingsQuery]);

  const saveScheduleResult = useCallback(async (input: {
    executionId: string;
    status: "completed" | "failed" | "paused";
    result: SignalPipelineResult | null;
    signalId: string | null;
    startedAt: number;
    trigger: "manual" | "scheduled";
    missedIntervals: number;
    reason: string | null;
  }) => {
    const finishedAt = Date.now();
    const stageResults = input.result?.stages ?? [];
    const dependencyStatus = input.result ? dependenciesFromStages(input.result) : { marketData: "unavailable" as const };
    await finishFn({ data: {
      executionId: input.executionId,
      status: input.status,
      dependencyStatus,
      stages: stageResults,
      failureReasons: input.result?.failureReasons ?? (input.reason ? [input.reason] : []),
      retryEligible: input.result?.retryEligible ?? false,
      resultSignalId: input.signalId,
    } });
    await recordRunFn({ data: {
      executionId: input.executionId,
      triggerKind: input.trigger,
      status: input.status,
      scheduledFor: input.trigger === "scheduled" ? new Date(input.startedAt).toISOString() : null,
      startedAt: new Date(input.startedAt).toISOString(),
      finishedAt: new Date(finishedAt).toISOString(),
      missedIntervals: input.missedIntervals,
      reason: input.reason,
    } });
    return finishedAt;
  }, [finishFn, recordRunFn]);

  const runAnalysis = useCallback(async (trigger: "manual" | "scheduled" = "manual", missedIntervals = 0, manualReady = true): Promise<void> => {
    if (runningRef.current) return;
    if (!user || !engineInput || !window || !settings) {
      setError("Sign in and wait for valid market data before running analysis.");
      return;
    }
    if (trigger === "manual" && !manualReady) {
      setError("Analysis is paused until the market data and safety checks are ready.");
      return;
    }
    runningRef.current = true;
    setRunning(true);
    setError(null);
    const startedAt = Date.now();
    const runKey = `signal.run:${startedAt}`;
    publishSignalRunEvent(runKey, "started", trigger === "manual" ? "Manual analysis requested" : "Scheduled analysis");
    const tfIdentity = (Object.keys(engineInput.timeframes) as Timeframe[]).map((timeframe) => {
      const candle = engineInput.timeframes[timeframe].candles.at(-1);
      return [timeframe, candle?.time ?? null, candle?.close ?? null];
    });
    const executionKey = `${trigger}:${window.sessionKey}:${fnv1a(JSON.stringify(tfIdentity))}:${Math.floor(startedAt / (settings.intervalSeconds * 1000))}`;
    let executionId: string | null = null;
    let pipelineResult: SignalPipelineResult | null = null;
    let signalId: string | null = null;

    try {
      const claim = await beginFn({ data: { executionKey, configVersion: ENGINE_VERSION, provenance: engineInput.provenance } });
      if (!claim.claimed || !claim.id) {
        publishSignalRunEvent(runKey, "skipped", "Already running or already processed");
        if (identity) lastAutoSnapshot.current = identity.marketKey;
        setError("Another analysis is already running, or this request was already processed.");
        return;
      }
      executionId = claim.id;
      const rows = historyQuery.data?.signals ?? [];
      pipelineResult = runSignalPipeline({
        engineInput,
        sessionKey: window.sessionKey,
        previous: priorSignals(rows),
        eventRisk: options.eventRisk,
        researchEvidence: options.researchEvidence,
      });
      setResult(pipelineResult);
      publishSignalStages(runKey, pipelineResult.stages);
      if (pipelineResult.status !== "completed" || !pipelineResult.signal || !pipelineResult.validationReport || !pipelineResult.dedupeKey) {
        const finalState = pipelineResult.status === "failed" ? "failed" : "paused";
        if (finalState === "failed") {
          try {
            await notifyFn({ data: { signalId: null, eventId: `system-error:${executionId}`, type: "system_error", priority: "high", title: "Analysis pipeline error", body: "A required analysis stage failed. The run was not marked complete." } });
          } catch {
            setError("The analysis failed and its alert could not be saved.");
          }
        }
        await saveScheduleResult({ executionId, status: finalState, result: pipelineResult, signalId: null, startedAt, trigger, missedIntervals, reason: pipelineResult.failureReasons.join(" ") || "Required dependencies were not ready." });
        await progressFn({ data: { lastAnalysisAt: new Date(startedAt).toISOString(), nextAnalysisAt: new Date(Date.now() + settings.intervalSeconds * 1000).toISOString(), status: finalState === "failed" ? "error" : "paused", pausedReason: pipelineResult.failureReasons.join(" ") || "Required dependencies were not ready." } });
        await settingsQuery.refetch();
        if (identity) lastAutoSnapshot.current = identity.marketKey;
        setError(pipelineResult.failureReasons.join(" ") || "The analysis was paused because required data was unavailable.");
        publishSignalRunEvent(runKey, finalState === "failed" ? "failed" : "paused", pipelineResult.failureReasons[0] ?? "Required data was unavailable");
        return;
      }

      const record = stagePayload(pipelineResult, startedAt, window.endAt, options.eventRisk);
      if (!record) throw new Error("The signal record was incomplete and was not saved.");
      const saved = await createSignalFn({ data: record });
      signalId = saved.id;
      if (saved.created) {
        const recommended = pipelineResult.recommendedStatus;
        if (!recommended) throw new Error("The pipeline returned no lifecycle decision.");
        if (pipelineResult.signal.signal !== "NO TRADE") {
          const approved = recommended === "APPROVED_FOR_ANALYTICAL_DISPLAY" || recommended === "CONDITIONALLY_APPROVED";
          try {
            await notifyFn({ data: {
              signalId,
              eventId: `signal:${signalId}:created`,
              type: approved ? "signal_created" : "validation_failure",
              priority: recommended === "APPROVED_FOR_ANALYTICAL_DISPLAY" ? "high" : "normal",
              title: approved ? `${pipelineResult.signal.signal} analytical output` : "Candidate not approved",
              body: `${record.instrument} · ${recommended.replaceAll("_", " ")} · ${pipelineResult.signal.evidenceScore.toFixed(1)}/100 evidence score. No orders are placed.`,
            } });
          } catch {
            setError("Signal history was saved, but its in-app alert could not be recorded.");
          }
        }
      }

      const finalizedAt = Date.now();
      const stages = pipelineResult.stages.map((stage) => stage.id === "audit-history" ? {
        ...stage,
        status: "completed" as const,
        completedAt: finalizedAt,
        dependencyStatus: { account: "ready" as const },
        summary: saved.created ? "Signal record and lifecycle events were saved." : "Equivalent completed-bar signal already exists; no duplicate record was created.",
      } : stage);
      pipelineResult = { ...pipelineResult, stages };
      setResult(pipelineResult);
      setRecentAnalyses((current) => [pipelineResult?.signal as SignalAnalysis, ...current].slice(0, 10));
      await saveScheduleResult({ executionId, status: "completed", result: pipelineResult, signalId, startedAt, trigger, missedIntervals, reason: saved.created ? null : "Duplicate signal suppressed." });
      await progressFn({ data: { lastAnalysisAt: new Date(startedAt).toISOString(), nextAnalysisAt: new Date(startedAt + settings.intervalSeconds * 1000).toISOString(), status: "completed", pausedReason: null } });
      await settingsQuery.refetch();
      if (identity) lastAutoSnapshot.current = identity.marketKey;
      await queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
      publishSignalRunEvent(runKey, "completed", `${pipelineResult.signal?.signal ?? "NO TRADE"} · ${pipelineResult.recommendedStatus?.replaceAll("_", " ") ?? "no lifecycle decision"}`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Signal analysis could not be completed.";
      setError(message);
      publishSignalRunEvent(runKey, "failed", message);
      if (identity) lastAutoSnapshot.current = identity.marketKey;
      if (executionId) {
        try {
          await notifyFn({ data: { signalId, eventId: `system-error:${executionId}`, type: "system_error", priority: "high", title: "Analysis run could not be completed", body: "A required save or lifecycle step failed. The run is not considered successful." } });
        } catch {
          // Keep pipeline recovery independent from optional alert delivery.
        }
        try {
          await saveScheduleResult({ executionId, status: "failed", result: pipelineResult, signalId, startedAt, trigger, missedIntervals, reason: message });
          await progressFn({ data: { lastAnalysisAt: new Date(startedAt).toISOString(), nextAnalysisAt: new Date(startedAt + settings.intervalSeconds * 1000).toISOString(), status: "error", pausedReason: message } });
          await settingsQuery.refetch();
        } catch {
          setError("The analysis failed and its final status could not be saved.");
        }
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [user, engineInput, window, settings, options.eventRisk, options.researchEvidence, historyQuery.data?.signals, beginFn, saveScheduleResult, progressFn, createSignalFn, transitionFn, notifyFn, queryClient, identity, settingsQuery.refetch]);

  useEffect(() => {
    if (!user || !settings || !scheduleDecision.shouldRun || !identity || running) return;
    if (lastAutoSnapshot.current === identity.marketKey) return;
    void runAnalysis("scheduled", scheduleDecision.missedIntervals);
  }, [user, settings, scheduleDecision.shouldRun, scheduleDecision.missedIntervals, identity, running, runAnalysis]);

  useEffect(() => {
    if (!user) {
      setRealtimeState("offline");
      return;
    }
    setRealtimeState("connecting");
    const channelName = `signal-dashboard-${user.id}-${crypto.randomUUID()}`;
    const channel = supabase.channel(channelName)
      .on("postgres_changes", { event: "*", schema: "public", table: "signal_records", filter: `user_id=eq.${user.id}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "signal_lifecycle_events", filter: `user_id=eq.${user.id}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "signal_notifications", filter: `user_id=eq.${user.id}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduler_state", filter: `user_id=eq.${user.id}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ["scheduler-settings", user.id] });
      })
      .subscribe((status) => {
        setRealtimeState(status === "SUBSCRIBED" ? "connected" : status === "CHANNEL_ERROR" ? "degraded" : status === "CLOSED" ? "offline" : "connecting");
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, queryClient]);

  useEffect(() => {
    const feed = options.feed;
    if (!user || !feed || options.now === null) return;
    const age = feed.lastUpdateMs === null ? Number.POSITIVE_INFINITY : Math.max(0, options.now - feed.lastUpdateMs);
    const healthy = feed.connected && age <= DEFAULT_CONFIG.maxTickAgeMs;
    const previous = feedAvailability.current?.userId === user.id ? feedAvailability.current : null;
    const transition = feedAlertTransition(previous, healthy);
    feedAvailability.current = { userId: user.id, healthy, everHealthy: Boolean(previous?.everHealthy || healthy) };
    if (!transition) return;
    const isRecovery = transition === "recovered";
    const eventId = `feed:${isRecovery ? "recovered" : "unavailable"}:${feed.instrument}:${feed.source}:${feed.lastUpdateMs ?? "unknown"}`;
    void notifyFn({ data: {
      signalId: null,
      eventId,
      type: isRecovery ? "feed_recovered" : "feed_disconnected",
      priority: isRecovery ? "normal" : "high",
      title: isRecovery ? "Market data feed recovered" : "Market data feed unavailable",
      body: `${feed.instrument} · ${feed.source} · ${healthy ? "fresh data resumed" : feed.connected ? "data is stale" : "connection is disconnected"}. Monitoring status is reflected on the dashboard.`,
    } }).catch(() => setError("A market-data status alert could not be saved."));
  }, [user, options.feed, options.now, notifyFn]);

  useEffect(() => {
    const event = options.eventRisk?.nextHigh;
    if (!user || !event || event.msTo <= 0 || event.msTo > 15 * 60_000) return;
    const eventId = `market-event:${event.currency}:${event.time}:${event.name}`;
    if (notifiedMarketEvents.current.has(eventId)) return;
    notifiedMarketEvents.current.add(eventId);
    void notifyFn({ data: {
      signalId: null,
      eventId,
      type: "market_event",
      priority: "high",
      title: "High-impact event approaching",
      body: `${event.currency} · ${event.name} is scheduled in about ${Math.max(1, Math.round(event.msTo / 60_000))} minutes. Event risk: ${options.eventRisk?.level ?? "UNKNOWN"}.`,
    } }).catch(() => setError("A market-event alert could not be saved."));
  }, [user, options.eventRisk?.nextHigh, options.eventRisk?.level, notifyFn]);

  useEffect(() => {
    if (!user || !historyQuery.data || options.now === null) return;
    const feed = options.feed;
    const feedAge = !feed || feed.lastUpdateMs === null ? Number.POSITIVE_INFINITY : Math.max(0, options.now - feed.lastUpdateMs);
    const referencePrice = feed?.lastTick ? (feed.lastTick.bid + feed.lastTick.ask) / 2 : null;
    const marketDataRef = {
      instrument: feed?.instrument ?? "unavailable",
      source: feed?.source ?? "unavailable",
      provenance: feed?.provenance ?? "sample",
      receivedAt: feed?.lastUpdateMs ?? null,
      connected: feed?.connected ?? false,
      referencePrice,
      regime: options.currentRegime,
      volatility: options.currentVolatility,
      marketStructure: options.currentStructure,
      eventRisk: options.eventRisk?.level ?? null,
    };
    for (const row of historyQuery.data.signals) {
      const status = row.current_status as SignalRecord["current_status"];
      if (status !== "ACTIVE" && status !== "UPDATED") continue;
      const payload = asObject(row.payload);
      const regime = asObject(payload?.["regime"] ?? null);
      const latestSnapshot = historyQuery.data.snapshots.find((snapshot) => snapshot.signal_id === row.id);
      const lastMonitored = latestSnapshot ? asObject(latestSnapshot.market_data_ref) : null;
      const savedRegime = lastMonitored?.["regime"] ?? regime?.["name"];
      const savedVolatility = lastMonitored?.["volatility"] ?? regime?.["volatility"];
      const savedStructure = lastMonitored?.["marketStructure"] ?? payload?.["marketStructure"];
      const savedEventRisk = lastMonitored?.["eventRisk"] ?? payload?.["eventRisk"];
      const decision = evaluateSignalMonitor({
        id: row.id,
        direction: row.direction as "LONG" | "SHORT",
        status: status as "ACTIVE" | "UPDATED",
        expiresAt: row.expires_at ? Date.parse(row.expires_at) : null,
        invalidationLevel: row.invalidation_level,
        targets: numericTargets(row.targets),
        entryZone: entryZone(row.entry_zone),
        marketRegime: typeof savedRegime === "string" ? savedRegime : row.market_regime,
        volatility: typeof savedVolatility === "string" ? savedVolatility : null,
        marketStructure: typeof savedStructure === "string" ? savedStructure : null,
        eventRisk: typeof savedEventRisk === "string" ? savedEventRisk : null,
      }, {
        nowMs: options.now,
        referencePrice,
        lastDataAtMs: feed?.lastUpdateMs ?? null,
        connected: feed?.connected ?? false,
        maxAgeMs: DEFAULT_CONFIG.maxTickAgeMs,
        regime: options.currentRegime,
        volatility: options.currentVolatility,
        marketStructure: options.currentStructure,
        eventRisk: options.eventRisk?.level ?? null,
      });
      const eventKey = `${row.id}:${decision.nextStatus ?? decision.state}:${decision.condition ?? "state"}`;
      const oldState = monitorSeen.current.get(row.id);
      if (oldState !== eventKey) {
        monitorSeen.current.set(row.id, eventKey);
        void monitoringSnapshotFn({ data: {
          signalId: row.id,
          capturedAt: new Date(options.now).toISOString(),
          referencePrice,
          dataFresh: Boolean(feed?.connected && feedAge <= DEFAULT_CONFIG.maxTickAgeMs),
          monitorState: decision.state,
          condition: decision.condition,
          marketDataRef,
        } }).then(() => queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] })).catch(() => setError("Signal monitoring history is temporarily unavailable."));
      }
      if (decision.nextStatus === null || decision.condition === null) continue;
      const uniqueEventKey = `${row.id}:${decision.nextStatus}:${decision.condition}`;
      if (monitorEvents.current.has(uniqueEventKey)) continue;
      monitorEvents.current.add(uniqueEventKey);
      const writeUpdate = decision.nextStatus === "UPDATED"
        ? monitoringUpdateFn({ data: { signalId: row.id, monitoringKey: uniqueEventKey, reason: decision.reason, triggeringEvent: decision.condition, marketDataRef } })
        : transitionFn({ data: { signalId: row.id, status: decision.nextStatus, reason: decision.reason, triggeringEvent: decision.condition, marketDataRef } });
      void writeUpdate.then(async () => {
        await notifyFn({ data: {
          signalId: row.id,
          eventId: `monitor:${uniqueEventKey}`,
          type: decision.nextStatus === "INVALIDATED" ? "signal_invalidated" : decision.nextStatus === "EXPIRED" ? "signal_expired" : "signal_updated",
          priority: decision.nextStatus === "INVALIDATED" || decision.nextStatus === "EXPIRED" ? "critical" : "normal",
          title: decision.nextStatus === "INVALIDATED" ? "Signal invalidated" : decision.nextStatus === "EXPIRED" ? "Signal expired" : "Signal updated",
          body: `${row.data_instrument}: ${decision.reason}`,
        } });
        await queryClient.invalidateQueries({ queryKey: ["signal-history", user.id] });
      }).catch(() => {
        monitorEvents.current.delete(uniqueEventKey);
        setError("A signal lifecycle update could not be saved.");
      });
    }
  }, [user, historyQuery.data, options.feed, options.now, options.currentRegime, options.currentVolatility, options.currentStructure, options.eventRisk?.level, monitoringSnapshotFn, monitoringUpdateFn, transitionFn, notifyFn, queryClient]);

  return {
    user,
    settings,
    lastAnalysisAt: settingsQuery.data?.lastAnalysisAt ?? null,
    settingsLoading: settingsQuery.isLoading,
    saveSettings,
    signals: historyQuery.data?.signals ?? [],
    events: historyQuery.data?.events ?? [],
    notifications: historyQuery.data?.notifications ?? [],
    historyLoading: historyQuery.isLoading,
    historyError: historyQuery.error,
    latestAnalysis: recentAnalyses[0] ?? null,
    latestSignal: historyQuery.data?.signals[0] ?? null,
    recentAnalyses,
    result,
    running,
    error,
    realtimeState,
    scheduleDecision,
    activeSignalCount: historyQuery.data?.signals.filter((row) => row.current_status === "ACTIVE" || row.current_status === "UPDATED").length ?? 0,
    runManual: (canRun: boolean) => runAnalysis("manual", 0, canRun),
    refetchHistory: () => historyQuery.refetch(),
  };
}