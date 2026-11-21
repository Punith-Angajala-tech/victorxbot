export const IST_OFFSET_MS = 330 * 60 * 1000;
const HOUR = 3_600_000;
export const DAY_MS = 24 * HOUR;

/** Primary analysis window: 7:00 PM – 10:00 PM IST. */
export const PRIMARY_SESSION = { startHour: 19, endHour: 22, label: "7:00 PM – 10:00 PM IST" } as const;

export interface PrimarySessionState {
  active: boolean;
  /** Start of the current session if active, otherwise the next one (UTC ms). */
  start: number;
  end: number;
  msToStart: number;
  msToEnd: number | null;
  progress: number;
  /** Start of the most recent session that has already begun (UTC ms). */
  lastStart: number;
}

function istMidnightUtc(nowMs: number): number {
  const ist = nowMs + IST_OFFSET_MS;
  return Math.floor(ist / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

export function getPrimarySession(nowMs: number): PrimarySessionState {
  const d0 = istMidnightUtc(nowMs);
  let start = d0 + PRIMARY_SESSION.startHour * HOUR;
  let end = d0 + PRIMARY_SESSION.endHour * HOUR;
  if (nowMs >= end) {
    start += DAY_MS;
    end += DAY_MS;
  }
  const active = nowMs >= start && nowMs < end;
  return {
    active,
    start,
    end,
    msToStart: active ? 0 : start - nowMs,
    msToEnd: active ? end - nowMs : null,
    progress: active ? (nowMs - start) / (end - start) : 0,
    lastStart: active ? start : start - DAY_MS,
  };
}

export type MarketHoursReason = "open" | "weekend" | "daily-break";

/**
 * Approximate spot-gold hours (UTC): Sunday 23:00 → Friday 22:00, with a daily
 * 22:00–23:00 maintenance break. Broker schedules and DST shift this; treat as indicative.
 */
export function getMarketHours(nowMs: number): { open: boolean; reason: MarketHoursReason } {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const h = d.getUTCHours();
  if (day === 6) return { open: false, reason: "weekend" };
  if (day === 5 && h >= 22) return { open: false, reason: "weekend" };
  if (day === 0 && h < 23) return { open: false, reason: "weekend" };
  if (h === 22) return { open: false, reason: "daily-break" };
  return { open: true, reason: "open" };
}

export type TradingSession = "Asia" | "London" | "London / New York" | "New York" | "Off-hours";

/** Indicative global session by UTC hour. */
export function getTradingSession(nowMs: number): TradingSession {
  const h = new Date(nowMs).getUTCHours();
  if (h >= 12 && h < 16) return "London / New York";
  if (h >= 7 && h < 12) return "London";
  if (h >= 16 && h < 21) return "New York";
  if (h >= 23 || h < 7) return "Asia";
  return "Off-hours";
}

const istFormatters = new Map<string, Intl.DateTimeFormat>();
export function formatIST(ms: number, opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" }): string {
  const key = JSON.stringify(opts);
  let f = istFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts });
    istFormatters.set(key, f);
  }
  return f.format(ms);
}
