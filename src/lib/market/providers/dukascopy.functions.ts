import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getMarketHours } from "../../session";
import { CandleAggregator } from "../services/CandleAggregator";
import { DataValidator } from "../services/DataValidator";
import { TimestampNormalizer } from "../services/TimestampNormalizer";
import type { Candle } from "../types";
import { countMissingBars } from "../validation";
import { decodeDayFile, dukascopyDayUrl, listDays } from "./dukascopy";

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RETRIES = 2;

export interface DayResult {
  date: string;
  status: "ok" | "empty" | "error";
  bars: number;
  error?: string;
}

export interface HistoryResult {
  candles: Candle[];
  days: DayResult[];
  duplicates: number;
  invalid: number;
  missingBars: number;
  fetchedAt: number;
  source: string;
}

const input = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

async function fetchDay(date: string): Promise<{ bytes: Uint8Array } | { error: string }> {
  let lastError = "unknown error";
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1)));
    try {
      const res = await fetch(dukascopyDayUrl(date), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { "User-Agent": "VICTOR-X research (historical candles)" },
      });
      if (res.status === 404) return { bytes: new Uint8Array() };
      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      if (!res.ok) return { error: `HTTP ${res.status}` };
      return { bytes: new Uint8Array(await res.arrayBuffer()) };
    } catch (e) {
      lastError = e instanceof Error && e.name === "TimeoutError" ? "request timed out" : "network error";
    }
  }
  return { error: `${lastError} after ${MAX_RETRIES + 1} attempts` };
}

/** Public, read-only: fetches Dukascopy 1m BID candles for up to 5 past UTC days. */
export const fetchDukascopyHistory = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data }): Promise<HistoryResult> => {
    const days = listDays(data.from, data.to);
    const todayStart = TimestampNormalizer.utcDayStart(new Date().toISOString().slice(0, 10))!;
    const results: DayResult[] = [];
    let all: Candle[] = [];
    let invalid = 0;

    for (const date of days) {
      const dayStart = TimestampNormalizer.utcDayStart(date)!;
      if (dayStart >= todayStart) {
        results.push({ date, status: "error", bars: 0, error: "Day not complete yet" });
        continue;
      }
      const r = await fetchDay(date);
      if ("error" in r) {
        results.push({ date, status: "error", bars: 0, error: r.error });
        continue;
      }
      try {
        const candles = decodeDayFile(r.bytes, dayStart);
        const valid = candles.filter((c) => DataValidator.validateCandle(c).length === 0);
        invalid += candles.length - valid.length;
        all = all.concat(valid);
        results.push({ date, status: valid.length ? "ok" : "empty", bars: valid.length });
      } catch {
        results.push({ date, status: "error", bars: 0, error: "could not decode file" });
      }
    }

    const { candles, duplicates } = CandleAggregator.normalizeSequence(all);
    return {
      candles,
      days: results,
      duplicates,
      invalid,
      missingBars: countMissingBars(candles, 60, (ms) => getMarketHours(ms).open),
      fetchedAt: Date.now(),
      source: "Dukascopy datafeed · BID · 1m",
    };
  });
