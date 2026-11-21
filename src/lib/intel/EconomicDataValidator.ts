import type { EconomicEvent, Impact } from "../calendar";

/** ISO-4217 codes the calendar may legitimately carry. Anything else is rejected, not guessed. */
export const KNOWN_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"]);

export interface CalendarValidationReport {
  received: number;
  accepted: number;
  missingFields: number;
  invalidTimestamps: number;
  invalidCurrency: number;
  duplicates: number;
  /** Holidays and currencies outside the calendar's scope — dropped by design, not errors. */
  outOfScope: number;
}

export const emptyCalendarReport = (): CalendarValidationReport => ({
  received: 0,
  accepted: 0,
  missingFields: 0,
  invalidTimestamps: 0,
  invalidCurrency: 0,
  duplicates: 0,
  outOfScope: 0,
});

export interface RawCalendarRow {
  name: unknown;
  currency: unknown;
  date: unknown;
  impact: unknown;
  previous: unknown;
  forecast: unknown;
  actual: unknown;
}

const IMPACTS: Record<string, Impact> = { high: "high", medium: "medium", low: "low" };
const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/**
 * Validate provider-neutral calendar rows. Each rejected row is counted by reason so the
 * UI can report data quality; rejected rows are never repaired or substituted.
 */
export function validateCalendarRows(
  rows: RawCalendarRow[],
  opts: { currencies: readonly string[]; nowMs: number; maxDistanceMs?: number },
): { events: EconomicEvent[]; report: CalendarValidationReport } {
  const report = emptyCalendarReport();
  const maxDistance = opts.maxDistanceMs ?? 21 * 24 * 3_600_000;
  const seen = new Set<string>();
  const events: EconomicEvent[] = [];
  for (const r of rows) {
    report.received++;
    const impactRaw = String(r.impact ?? "").toLowerCase();
    if (impactRaw === "holiday" || impactRaw === "non-economic") {
      report.outOfScope++;
      continue;
    }
    const name = text(r.name);
    const currency = text(r.currency)?.toUpperCase() ?? null;
    const impact = IMPACTS[impactRaw];
    if (!name || !currency || !impact || r.date == null || r.date === "") {
      report.missingFields++;
      continue;
    }
    if (!/^[A-Z]{3}$/.test(currency) || !KNOWN_CURRENCIES.has(currency)) {
      report.invalidCurrency++;
      continue;
    }
    if (!opts.currencies.includes(currency)) {
      report.outOfScope++;
      continue;
    }
    const time = typeof r.date === "number" ? r.date : Date.parse(String(r.date));
    if (!Number.isFinite(time) || Math.abs(time - opts.nowMs) > maxDistance) {
      report.invalidTimestamps++;
      continue;
    }
    const id = `${time}|${currency}|${name}`;
    if (seen.has(id)) {
      report.duplicates++;
      continue;
    }
    seen.add(id);
    events.push({ id, name, currency, time, previous: text(r.previous), forecast: text(r.forecast), actual: text(r.actual), impact, provenance: "live" });
  }
  report.accepted = events.length;
  events.sort((a, b) => a.time - b.time);
  return { events, report };
}
