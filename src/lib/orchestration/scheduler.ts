import type { ScheduleDecision, SchedulerSettings, SessionWindow } from "./types";

export const DEFAULT_SCHEDULER_SETTINGS: SchedulerSettings = {
  enabled: true,
  notificationsEnabled: true,
  intervalSeconds: 300,
  cooldownSeconds: 300,
  sessionStartMinute: 19 * 60,
  sessionEndMinute: 22 * 60,
  timeZone: "Asia/Kolkata",
  outsideSessionPolicy: "monitor_only",
};

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function localParts(epochMs: number, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(epochMs));
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((part) => part.type === type)?.value;
    if (value === undefined) throw new Error(`Missing ${type} from timezone formatter`);
    return Number(value);
  };
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

function shiftDate(date: Pick<LocalParts, "year" | "month" | "day">, offsetDays: number): Pick<LocalParts, "year" | "month" | "day"> {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + offsetDays));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

function localTimeToUtc(date: Pick<LocalParts, "year" | "month" | "day">, minuteOfDay: number, timeZone: string): number {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const wallClockAsUtc = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const actualLocal = localParts(wallClockAsUtc, timeZone);
  const actualLocalAsUtc = Date.UTC(actualLocal.year, actualLocal.month - 1, actualLocal.day, actualLocal.hour, actualLocal.minute);
  return wallClockAsUtc - (actualLocalAsUtc - wallClockAsUtc);
}

function dateKey(date: Pick<LocalParts, "year" | "month" | "day">): string {
  return `${date.year.toString().padStart(4, "0")}-${date.month.toString().padStart(2, "0")}-${date.day.toString().padStart(2, "0")}`;
}

export function getSessionWindow(nowMs: number, settings: SchedulerSettings): SessionWindow {
  const local = localParts(nowMs, settings.timeZone);
  const localMinute = local.hour * 60 + local.minute;
  const startMinute = settings.sessionStartMinute;
  const endMinute = settings.sessionEndMinute;
  if (startMinute === endMinute) throw new Error("Analysis session start and end must differ");

  let active: boolean;
  let startDate: Pick<LocalParts, "year" | "month" | "day">;
  let endDate: Pick<LocalParts, "year" | "month" | "day">;
  if (startMinute < endMinute) {
    active = localMinute >= startMinute && localMinute < endMinute;
    if (active || localMinute < startMinute) {
      startDate = local;
      endDate = local;
    } else {
      startDate = shiftDate(local, 1);
      endDate = startDate;
    }
  } else if (localMinute >= startMinute) {
    active = true;
    startDate = local;
    endDate = shiftDate(local, 1);
  } else if (localMinute < endMinute) {
    active = true;
    startDate = shiftDate(local, -1);
    endDate = local;
  } else {
    active = false;
    startDate = local;
    endDate = shiftDate(local, 1);
  }

  return {
    active,
    startAt: localTimeToUtc(startDate, startMinute, settings.timeZone),
    endAt: localTimeToUtc(endDate, endMinute, settings.timeZone),
    sessionKey: dateKey(startDate),
  };
}

export function isCooldownBlocking(input: { nowMs: number; lastAnalysisAt: number | null; cooldownSeconds: number; criticalInvalidation: boolean }): boolean {
  if (input.criticalInvalidation || input.lastAnalysisAt === null) return false;
  return input.nowMs < input.lastAnalysisAt + input.cooldownSeconds * 1000;
}

export function evaluateSchedule(input: {
  nowMs: number;
  settings: SchedulerSettings;
  lastAnalysisAt: number | null;
  lastSnapshotKey: string | null;
  currentSnapshotKey: string | null;
  feedReady: boolean;
  running: boolean;
  eventRisk: "NORMAL" | "ELEVATED" | "HIGH" | "EXTREME" | "UNKNOWN";
}): ScheduleDecision {
  const window = getSessionWindow(input.nowMs, input.settings);
  const intervalMs = input.settings.intervalSeconds * 1000;
  const cooldownMs = input.settings.cooldownSeconds * 1000;
  const cooldownRemainingMs = input.lastAnalysisAt === null ? 0 : Math.max(0, input.lastAnalysisAt + cooldownMs - input.nowMs);
  const dueAt = input.lastAnalysisAt === null ? window.startAt : input.lastAnalysisAt + intervalMs;
  const nextAt = Math.max(dueAt, input.lastAnalysisAt === null ? dueAt : input.lastAnalysisAt + cooldownMs);
  const missedIntervals = input.lastAnalysisAt === null || input.nowMs <= dueAt ? 0 : Math.floor((input.nowMs - dueAt) / intervalMs);
  const paused = (reason: string, next: number | null = nextAt): ScheduleDecision => ({ shouldRun: false, status: "paused", reason, nextAt: next, cooldownRemainingMs, missedIntervals });
  const idle = (reason: string, next: number | null = nextAt): ScheduleDecision => ({ shouldRun: false, status: "idle", reason, nextAt: next, cooldownRemainingMs, missedIntervals });

  if (!input.settings.enabled) return paused("Automatic analysis is off.", null);
  if (!window.active) {
    const reason = input.settings.outsideSessionPolicy === "pause" ? "Outside the configured session; scheduler paused." : "Outside the configured session; monitoring only.";
    return input.settings.outsideSessionPolicy === "pause" ? paused(reason, window.startAt) : idle(reason, window.startAt);
  }
  if (input.running) return paused("An analysis is already running.");
  if (!input.feedReady) return paused("Validated, fresh market data is unavailable.");
  if (input.eventRisk === "EXTREME") return paused("Extreme event risk is active; waiting before a scheduled scan.");
  if (input.currentSnapshotKey === null || input.currentSnapshotKey === input.lastSnapshotKey) return idle("Waiting for a new completed market bar.");
  if (input.nowMs < nextAt) return idle(cooldownRemainingMs > 0 ? "Cooldown is active." : "Next scheduled interval has not arrived.");
  return {
    shouldRun: true,
    status: "scanning",
    reason: input.eventRisk === "UNKNOWN" ? "Analysis is conditional: economic event risk is unknown." : "New completed data is ready for analysis.",
    nextAt,
    cooldownRemainingMs,
    missedIntervals,
  };
}