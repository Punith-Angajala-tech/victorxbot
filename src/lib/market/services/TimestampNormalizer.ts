import { formatIST } from "../../session";

/** Seconds-since-epoch values are below this; milliseconds are above (≈ year 5138 cutoff). */
const SECONDS_CUTOFF = 1e11;
const TZ_DESIGNATOR = /(Z|[+-]\d{2}:?\d{2})$/i;

export type TimeUnit = "s" | "ms";

/**
 * Single source of truth for time: every provider timestamp becomes UTC milliseconds.
 * Ambiguous inputs (ISO strings without a zone) are rejected instead of guessed.
 */
export const TimestampNormalizer = {
  toUtcMs(input: number | string | Date, unit?: TimeUnit): number | null {
    if (input instanceof Date) {
      const t = input.getTime();
      return Number.isFinite(t) ? t : null;
    }
    if (typeof input === "number") {
      if (!Number.isFinite(input) || input <= 0) return null;
      const u = unit ?? (input < SECONDS_CUTOFF ? "s" : "ms");
      return Math.round(u === "s" ? input * 1000 : input);
    }
    const s = input.trim();
    if (/^\d+(\.\d+)?$/.test(s)) return TimestampNormalizer.toUtcMs(Number(s), unit);
    if (!TZ_DESIGNATOR.test(s)) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : null;
  },

  toUtcSeconds(ms: number): number {
    return Math.floor(ms / 1000);
  },

  /** UTC midnight of a YYYY-MM-DD calendar date. */
  utcDayStart(date: string): number | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const t = Date.parse(`${date}T00:00:00Z`);
    return Number.isFinite(t) ? t : null;
  },

  /** "21 Nov 2026, 17:02:00 IST" — display only; storage stays UTC. */
  formatIst(ms: number): string {
    return `${formatIST(ms, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST`;
  },
};
