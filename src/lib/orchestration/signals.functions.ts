import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json, Tables } from "@/integrations/supabase/types";
import { isRecommendationConsistent } from "./lifecycle";
import type { PipelineStageResult } from "./types";

const schedulerSchema = z.object({
  enabled: z.boolean(),
  notificationsEnabled: z.boolean(),
  intervalSeconds: z.number().int().min(60).max(3600),
  cooldownSeconds: z.number().int().min(0).max(7200),
  sessionStartMinute: z.number().int().min(0).max(1439),
  sessionEndMinute: z.number().int().min(0).max(1439),
  timeZone: z.string().min(1).max(64),
  outsideSessionPolicy: z.enum(["monitor_only", "pause"]),
});

const provenanceSchema = z.enum(["live", "historical", "sample", "simulated"]);
const terminalStatusSchema = z.enum(["completed", "failed", "paused"]);
const recordSignalSchema = z.object({
  idempotencyKey: z.string().min(1).max(512),
  instrument: z.string().min(1).max(64),
  dataInstrument: z.string().min(1).max(64),
  direction: z.enum(["LONG", "SHORT", "NO TRADE"]),
  recommendedStatus: z.enum(["APPROVED_FOR_ANALYTICAL_DISPLAY", "CONDITIONALLY_APPROVED", "REJECTED", "INSUFFICIENT EVIDENCE"]),
  referencePrice: z.number().nullable(),
  entryZone: z.object({ low: z.number(), high: z.number() }).nullable(),
  targets: z.array(z.number()),
  invalidationLevel: z.number().nullable(),
  analyticalScore: z.number().min(0).max(100),
  validationStatus: z.string().min(1).max(64),
  validationReportId: z.string().nullable(),
  source: z.string().min(1).max(256),
  provenance: provenanceSchema,
  analysisAt: z.string().datetime(),
  timeframe: z.string().min(1).max(32),
  marketRegime: z.string().min(1).max(64),
  strategyVersion: z.string().min(1).max(64),
  expiresAt: z.string().datetime().nullable(),
  payload: z.record(z.string(), z.unknown()),
  marketDataRef: z.record(z.string(), z.unknown()),
  validationRef: z.record(z.string(), z.unknown()),
});

const signalStatusSchema = z.enum([
  "ACTIVE",
  "UPDATED",
  "INVALIDATED",
  "EXPIRED",
  "CANCELLED",
]);

function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

function readJsonField(value: Json, field: string): Json | undefined {
  if (value === null || Array.isArray(value) || typeof value !== "object") return undefined;
  return value[field];
}

function readStringField(value: Json, field: string): string | null {
  const fieldValue = readJsonField(value, field);
  return typeof fieldValue === "string" ? fieldValue : null;
}

function readBooleanField(value: Json, field: string): boolean {
  return readJsonField(value, field) === true;
}

function objectField(value: Record<string, unknown>, field: string): Record<string, unknown> | null {
  const fieldValue = value[field];
  if (fieldValue === null || Array.isArray(fieldValue) || typeof fieldValue !== "object") return null;
  return fieldValue as Record<string, unknown>;
}

function schedulerDto(row: Tables<"scheduler_state">) {
  return {
    enabled: row.enabled,
    notificationsEnabled: row.notifications_enabled,
    intervalSeconds: row.interval_seconds,
    cooldownSeconds: row.cooldown_seconds,
    sessionStartMinute: row.session_start_minute,
    sessionEndMinute: row.session_end_minute,
    timeZone: row.timezone,
    outsideSessionPolicy: row.outside_session_policy as "monitor_only" | "pause",
    lastAnalysisAt: row.last_analysis_at,
    nextAnalysisAt: row.next_analysis_at,
    schedulerStatus: row.scheduler_status,
    pausedReason: row.paused_reason,
  };
}

export const getSchedulerSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = context.userId;
    const { data: existing, error } = await context.supabase.from("scheduler_state").select("*").eq("user_id", userId).maybeSingle();
    if (error) throw new Error("Scheduler settings could not be loaded.");
    if (existing) return schedulerDto(existing);

    const { data: created, error: insertError } = await context.supabase.from("scheduler_state").insert({ user_id: userId }).select("*").single();
    if (created) return schedulerDto(created);
    if (insertError) {
      const { data: raced, error: readError } = await context.supabase.from("scheduler_state").select("*").eq("user_id", userId).maybeSingle();
      if (!readError && raced) return schedulerDto(raced);
      throw new Error("Default scheduler settings could not be created.");
    }
    throw new Error("Scheduler settings could not be initialized.");
  });

export const saveSchedulerSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => schedulerSchema.parse(value))
  .handler(async ({ data, context }) => {
    if (data.sessionStartMinute === data.sessionEndMinute) throw new Error("Session start and end must differ.");
    try {
      new Intl.DateTimeFormat("en", { timeZone: data.timeZone });
    } catch {
      throw new Error("Choose a valid timezone.");
    }
    const { data: row, error } = await context.supabase
      .from("scheduler_state")
      .upsert({
        user_id: context.userId,
        enabled: data.enabled,
        notifications_enabled: data.notificationsEnabled,
        interval_seconds: data.intervalSeconds,
        cooldown_seconds: data.cooldownSeconds,
        session_start_minute: data.sessionStartMinute,
        session_end_minute: data.sessionEndMinute,
        timezone: data.timeZone,
        outside_session_policy: data.outsideSessionPolicy,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" })
      .select("*")
      .single();
    if (error || !row) throw new Error("Scheduler settings could not be saved.");
    return schedulerDto(row);
  });

export const beginPipelineExecution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ executionKey: z.string().min(1).max(512), configVersion: z.string().min(1), provenance: provenanceSchema }).parse(value))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("begin_pipeline_execution_secure", {
      p_user_id: context.userId,
      p_execution_key: data.executionKey,
      p_config_version: data.configVersion,
      p_data_provenance: data.provenance,
    });
    if (error) throw new Error("Analysis could not reserve a unique run.");
    return { claimed: readBooleanField(result, "claimed"), id: readStringField(result, "id") };
  });

export const finishPipelineExecution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    executionId: z.string().uuid(),
    status: terminalStatusSchema,
    dependencyStatus: z.record(z.string(), z.enum(["ready", "degraded", "unavailable"])),
    stages: z.array(z.unknown()),
    failureReasons: z.array(z.string()),
    retryEligible: z.boolean(),
    resultSignalId: z.string().uuid().nullable(),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const args = {
      p_user_id: context.userId,
      p_execution_id: data.executionId,
      p_status: data.status,
      p_dependency_status: toJson(data.dependencyStatus),
      p_stage_results: toJson(data.stages),
      p_failure_reasons: data.failureReasons,
      p_retry_eligible: data.retryEligible,
      ...(data.resultSignalId ? { p_result_signal_id: data.resultSignalId } : {}),
    };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("finish_pipeline_execution_secure", args);
    if (error) throw new Error("Analysis run could not be finalized.");
    return { ok: true };
  });

export const createSignalRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => recordSignalSchema.parse(value))
  .handler(async ({ data, context }) => {
    const report = objectField(data.payload, "independentReport");
    const criticalChecks = data.validationRef["criticalChecks"];
    const criticalFailure = Array.isArray(criticalChecks) && criticalChecks.some((item) => {
      if (item === null || Array.isArray(item) || typeof item !== "object") return false;
      return item["status"] === "FAIL";
    });
    const recommendationValid = isRecommendationConsistent({
      direction: data.direction,
      recommendation: data.recommendedStatus,
      engineValidation: typeof data.payload["engineValidation"] === "string" ? data.payload["engineValidation"] : null,
      reportStatus: typeof report?.["status"] === "string" ? report["status"] : null,
      qualityStatus: typeof report?.["qualityStatus"] === "string" ? report["qualityStatus"] : null,
      criticalFailure,
    });
    if (!recommendationValid) throw new Error("The signal recommendation did not pass server-side evidence checks.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("create_signal_record_secure", { p_user_id: context.userId, p_record: toJson(data) });
    if (error) throw new Error("Signal history could not be recorded.");
    const id = readStringField(result, "id");
    if (!id) throw new Error("Signal history returned no record identifier.");
    return { id, created: readBooleanField(result, "created"), currentStatus: readStringField(result, "currentStatus") };
  });

export const transitionSignalRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    signalId: z.string().uuid(),
    status: signalStatusSchema,
    reason: z.string().min(1).max(1000),
    triggeringEvent: z.string().min(1).max(128),
    marketDataRef: z.record(z.string(), z.unknown()).default({}),
    validationRef: z.record(z.string(), z.unknown()).default({}),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("transition_signal_secure", {
      p_user_id: context.userId,
      p_signal_id: data.signalId,
      p_new_status: data.status,
      p_reason: data.reason,
      p_triggering_event: data.triggeringEvent,
      p_market_data_ref: toJson(data.marketDataRef),
      p_validation_ref: toJson(data.validationRef),
    });
    if (error) throw new Error("Signal status could not be changed safely.");
    return { ok: true };
  });

export const recordScheduleRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    executionId: z.string().uuid().nullable(),
    triggerKind: z.enum(["manual", "scheduled", "market_event", "recovery"]),
    status: z.enum(["started", "completed", "skipped", "failed", "paused"]),
    scheduledFor: z.string().datetime().nullable(),
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime().nullable(),
    missedIntervals: z.number().int().min(0),
    reason: z.string().nullable(),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("analysis_schedule_runs").insert({
      user_id: context.userId,
      execution_id: data.executionId,
      trigger_kind: data.triggerKind,
      status: data.status,
      scheduled_for: data.scheduledFor,
      started_at: data.startedAt,
      finished_at: data.finishedAt,
      missed_intervals: data.missedIntervals,
      reason: data.reason,
    });
    if (error) throw new Error("Scheduler history could not be saved.");
    return { ok: true };
  });

export const updateSchedulerProgress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    lastAnalysisAt: z.string().datetime().nullable(),
    nextAnalysisAt: z.string().datetime().nullable(),
    status: z.enum(["idle", "scanning", "analyzing", "validating", "completed", "paused", "error"]),
    pausedReason: z.string().nullable(),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("scheduler_state").update({
      last_analysis_at: data.lastAnalysisAt,
      next_analysis_at: data.nextAnalysisAt,
      scheduler_status: data.status,
      paused_reason: data.pausedReason,
      updated_at: new Date().toISOString(),
    }).eq("user_id", context.userId);
    if (error) throw new Error("Scheduler status could not be updated.");
    return { ok: true };
  });

export const saveMonitoringSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    signalId: z.string().uuid(),
    capturedAt: z.string().datetime(),
    referencePrice: z.number().nullable(),
    dataFresh: z.boolean(),
    monitorState: z.enum(["available", "degraded", "unavailable"]),
    condition: z.string().nullable(),
    marketDataRef: z.record(z.string(), z.unknown()),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("signal_monitoring_snapshots").insert({
      user_id: context.userId,
      signal_id: data.signalId,
      captured_at: data.capturedAt,
      reference_price: data.referencePrice,
      data_fresh: data.dataFresh,
      monitor_state: data.monitorState,
      detected_condition: data.condition,
      market_data_ref: toJson(data.marketDataRef),
    });
    if (error) throw new Error("Signal monitoring history could not be saved.");
    return { ok: true };
  });

export const recordSignalMonitoringUpdate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    signalId: z.string().uuid(),
    monitoringKey: z.string().min(1).max(512),
    reason: z.string().min(1).max(1000),
    triggeringEvent: z.string().min(1).max(128),
    marketDataRef: z.record(z.string(), z.unknown()),
    validationRef: z.record(z.string(), z.unknown()).default({}),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("record_signal_monitoring_update_secure", {
      p_user_id: context.userId,
      p_signal_id: data.signalId,
      p_monitoring_key: data.monitoringKey,
      p_reason: data.reason,
      p_triggering_event: data.triggeringEvent,
      p_market_data_ref: toJson(data.marketDataRef),
      p_validation_ref: toJson(data.validationRef),
    });
    if (error) throw new Error("Signal monitoring update could not be recorded.");
    return { ok: true };
  });

export const createSignalNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    signalId: z.string().uuid().nullable(),
    eventId: z.string().min(1).max(512),
    type: z.string().min(1).max(64),
    priority: z.enum(["low", "normal", "high", "critical"]),
    title: z.string().min(1).max(160),
    body: z.string().min(1).max(1000),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: settings, error: settingsError } = await context.supabase.from("scheduler_state").select("notifications_enabled").eq("user_id", context.userId).maybeSingle();
    if (settingsError) throw new Error("Notification preferences could not be checked.");
    if (settings?.notifications_enabled === false) return { ok: true, suppressed: true };
    const { error } = await context.supabase.from("signal_notifications").upsert({
      user_id: context.userId,
      signal_id: data.signalId,
      event_id: data.eventId,
      notification_type: data.type,
      priority: data.priority,
      title: data.title,
      body: data.body,
    }, { onConflict: "user_id,event_id", ignoreDuplicates: true });
    if (error) throw new Error("Notification could not be saved.");
    return { ok: true, suppressed: false };
  });

export const markNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ id: z.string().uuid() }).parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("signal_notifications").update({ read_at: new Date().toISOString() }).eq("id", data.id).eq("user_id", context.userId);
    if (error) throw new Error("Notification could not be marked as read.");
    return { ok: true };
  });

export const listSignalRecords = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: signals, error } = await context.supabase.from("signal_records").select("*").eq("user_id", context.userId).order("analysis_at", { ascending: false }).limit(200);
    if (error) throw new Error("Signal history could not be loaded.");
    const ids = signals.map((signal) => signal.id);
    const eventsQuery = ids.length > 0
      ? context.supabase.from("signal_lifecycle_events").select("*").eq("user_id", context.userId).in("signal_id", ids).order("occurred_at", { ascending: false }).limit(1000)
      : Promise.resolve({ data: [] as Tables<"signal_lifecycle_events">[], error: null });
    const snapshotsQuery = ids.length > 0
      ? context.supabase.from("signal_monitoring_snapshots").select("*").eq("user_id", context.userId).in("signal_id", ids).order("captured_at", { ascending: false }).limit(1000)
      : Promise.resolve({ data: [] as Tables<"signal_monitoring_snapshots">[], error: null });
    const [eventsResult, notificationsResult, snapshotsResult] = await Promise.all([
      eventsQuery,
      context.supabase.from("signal_notifications").select("*").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(100),
      snapshotsQuery,
    ]);
    if (eventsResult.error || notificationsResult.error || snapshotsResult.error) throw new Error("Signal history details could not be loaded.");
    return { signals, events: eventsResult.data, notifications: notificationsResult.data, snapshots: snapshotsResult.data };
  });

export type SchedulerSettingsDto = Awaited<ReturnType<typeof getSchedulerSettings>>;
export type SignalHistoryDto = Awaited<ReturnType<typeof listSignalRecords>>;
export type SignalRecordInput = z.infer<typeof recordSignalSchema>;
export type PersistedStage = PipelineStageResult;