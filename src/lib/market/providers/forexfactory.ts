import type { EconomicEvent } from "../../calendar";
import { validateCalendarRows, type CalendarValidationReport, type RawCalendarRow } from "../../intel/EconomicDataValidator";

export const FOREX_FACTORY_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
/** Currencies whose releases move gold most. */
export const CALENDAR_CURRENCIES = ["USD", "EUR"] as const;
/** The free weekly feed publishes forecast and previous values but never actual figures. */
export const FOREX_FACTORY_HAS_ACTUALS = false;

function toRows(raw: unknown): RawCalendarRow[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((o) => ({ name: o["title"], currency: o["country"], date: o["date"], impact: o["impact"], previous: o["previous"], forecast: o["forecast"], actual: o["actual"] }));
}

/** Forex Factory weekly feed → validated events (UTC ms) plus a per-reason rejection report. */
export function parseForexFactoryDetailed(
  raw: unknown,
  opts: { currencies?: readonly string[]; nowMs?: number } = {},
): { events: EconomicEvent[]; report: CalendarValidationReport } {
  const rows = toRows(raw);
  // Anchor the sanity window on the feed itself when no clock is supplied (tests, parsing offline files).
  const anchor = opts.nowMs ?? rows.map((r) => Date.parse(String(r.date ?? ""))).find(Number.isFinite) ?? Date.now();
  return validateCalendarRows(rows, { currencies: opts.currencies ?? CALENDAR_CURRENCIES, nowMs: anchor });
}

/**
 * Forex Factory weekly feed → calendar events (UTC ms). Holidays, other currencies and
 * rows with unparseable dates are dropped. The feed has no "actual" values.
 */
export function parseForexFactory(raw: unknown, currencies: readonly string[] = CALENDAR_CURRENCIES): EconomicEvent[] {
  return parseForexFactoryDetailed(raw, { currencies }).events;
}

/**
 * Approximate end of the published week (Forex Factory weeks run Sunday–Saturday, New York time).
 * Events after this instant are not yet published, which the risk monitor reports as a coverage gap.
 */
export function forexFactoryCoverageEnd(events: EconomicEvent[]): number | null {
  if (events.length === 0) return null;
  const DAY = 86_400_000;
  // Shift into New York (UTC-5, ignoring DST — at most an hour early) to find that week's Sunday.
  const shifted = events[0]!.time - 5 * 3_600_000;
  const day = new Date(shifted).getUTCDay();
  const sundayNy = Math.floor(shifted / DAY) * DAY - day * DAY;
  return sundayNy + 7 * DAY + 5 * 3_600_000 - 3_600_000;
}
