import { lzmaDecompress } from "../lzma";
import { TimestampNormalizer } from "../services/TimestampNormalizer";
import type { Candle } from "../types";

/**
 * Dukascopy public datafeed: one LZMA-compressed .bi5 file of 1-minute candles per
 * UTC day. Each record is 24 bytes big-endian:
 *   int32 seconds-from-day-start, int32 open, int32 close, int32 low, int32 high, float32 volume
 * XAUUSD prices are integers scaled by 1000.
 */
export const DUKASCOPY_BASE = "https://datafeed.dukascopy.com/datafeed";
export const DUKASCOPY_XAU_SCALE = 1000;
export const DUKASCOPY_MAX_DAYS = 5;
const RECORD = 24;

export type Side = "BID" | "ASK";

export function dukascopyDayUrl(date: string, side: Side = "BID"): string {
  const [y, m, d] = date.split("-");
  // Months are zero-based in Dukascopy paths.
  const month = String(Number(m) - 1).padStart(2, "0");
  return `${DUKASCOPY_BASE}/XAUUSD/${y}/${month}/${d}/${side}_candles_min_1.bi5`;
}

export function parseCandleRecords(raw: Uint8Array, dayStartMs: number, scale = DUKASCOPY_XAU_SCALE): Candle[] {
  if (raw.length % RECORD !== 0) throw new Error(`Corrupt candle file: ${raw.length} bytes is not a multiple of ${RECORD}`);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const daySec = TimestampNormalizer.toUtcSeconds(dayStartMs);
  const out: Candle[] = [];
  for (let off = 0; off < raw.length; off += RECORD) {
    out.push({
      time: daySec + view.getInt32(off, false),
      open: view.getInt32(off + 4, false) / scale,
      close: view.getInt32(off + 8, false) / scale,
      low: view.getInt32(off + 12, false) / scale,
      high: view.getInt32(off + 16, false) / scale,
      volume: view.getFloat32(off + 20, false),
    });
  }
  return out;
}

/** Empty files mean "no data for this day" (weekends, holidays). */
export function decodeDayFile(bytes: Uint8Array, dayStartMs: number): Candle[] {
  if (bytes.length === 0) return [];
  return parseCandleRecords(lzmaDecompress(bytes), dayStartMs);
}

/** Inclusive list of UTC dates between from/to, capped at `maxDays`. */
export function listDays(from: string, to: string, maxDays = DUKASCOPY_MAX_DAYS): string[] {
  const a = TimestampNormalizer.utcDayStart(from);
  const b = TimestampNormalizer.utcDayStart(to);
  if (a === null || b === null) throw new Error("Dates must be YYYY-MM-DD");
  if (b < a) throw new Error("End date is before start date");
  const days: string[] = [];
  for (let t = a; t <= b; t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
  if (days.length > maxDays) throw new Error(`Range limited to ${maxDays} days`);
  return days;
}
