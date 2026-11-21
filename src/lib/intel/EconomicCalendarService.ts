import type { EconomicEvent, Impact } from "../calendar";
import { formatIST } from "../session";

export type EventStatus = "upcoming" | "released" | "delayed" | "unavailable";

export const STATUS_LABEL: Record<EventStatus, string> = {
  upcoming: "Upcoming",
  released: "Released",
  delayed: "Delayed",
  unavailable: "Actual unavailable",
};

export const COUNTRY: Record<string, string> = {
  USD: "United States",
  EUR: "Euro Area",
  GBP: "United Kingdom",
  JPY: "Japan",
  AUD: "Australia",
  NZD: "New Zealand",
  CAD: "Canada",
  CHF: "Switzerland",
  CNY: "China",
};

/** US releases that matter most for gold. Order matters: specific patterns are checked first. */
export const GOLD_PRIORITY_EVENTS = [
  { id: "fed-rate", label: "Fed rate decision", re: /federal funds rate|fed (interest )?rate decision|fomc statement/i },
  { id: "fomc", label: "FOMC meeting / minutes", re: /\bfomc\b(?!.*speaks)|fomc meeting minutes|fomc press conference/i },
  { id: "fed-speech", label: "Fed speech", re: /\b(fed chair(man)?|fomc member|fed governor)\b.*\bspeaks\b|\b(powell|warsh)\b/i },
  { id: "nfp", label: "Non-Farm Payrolls", re: /non-?farm (employment|payrolls)|\bnfp\b/i },
  { id: "unemployment", label: "Unemployment rate", re: /unemployment rate/i },
  { id: "claims", label: "Initial jobless claims", re: /unemployment claims|jobless claims/i },
  { id: "pce", label: "PCE inflation", re: /\bpce\b/i },
  { id: "cpi", label: "CPI", re: /\bcpi\b/i },
  { id: "ppi", label: "PPI", re: /\bppi\b/i },
  { id: "gdp", label: "GDP", re: /\bgdp\b/i },
  { id: "retail", label: "Retail sales", re: /retail sales/i },
  { id: "ism-mfg", label: "ISM Manufacturing PMI", re: /ism manufacturing/i },
  { id: "ism-svc", label: "ISM Services PMI", re: /ism (services|non-manufacturing)/i },
  { id: "treasury", label: "Treasury / auction", re: /bond auction|treasury|\btic\b/i },
] as const;

export type GoldPriorityId = (typeof GOLD_PRIORITY_EVENTS)[number]["id"];

export function goldPriorityOf(e: Pick<EconomicEvent, "name" | "currency">): { id: GoldPriorityId; label: string } | null {
  if (e.currency !== "USD") return null;
  const hit = GOLD_PRIORITY_EVENTS.find((p) => p.re.test(e.name));
  return hit ? { id: hit.id, label: hit.label } : null;
}

/**
 * Release status. When a provider publishes actual figures, a passed event without one is
 * "delayed" for `delayGraceMs`; providers that never publish actuals report "unavailable".
 */
export function eventStatus(e: Pick<EconomicEvent, "time" | "actual">, nowMs: number, opts: { feedHasActuals: boolean; delayGraceMs?: number }): EventStatus {
  if (e.time > nowMs) return "upcoming";
  if (e.actual !== null) return "released";
  if (opts.feedHasActuals && nowMs - e.time <= (opts.delayGraceMs ?? 30 * 60_000)) return "delayed";
  return "unavailable";
}

/** Parses "0.3%", "221K", "-1.2M", "<0.1%" into a number + unit. Null when not numeric. */
export function parseEconomicValue(v: string | null): { value: number; unit: string } | null {
  if (!v) return null;
  const m = /^\s*[<>]?\s*(-?\d+(?:\.\d+)?)\s*(%|K|M|B|T)?\s*$/i.exec(v);
  if (!m) return null;
  const mult: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
  const unit = (m[2] ?? "").toUpperCase();
  const n = Number(m[1]);
  return { value: unit === "%" ? n : n * (mult[unit] ?? 1), unit: unit === "%" ? "%" : "" };
}

export type SurpriseMagnitude = "in-line" | "notable" | "large";

export interface Surprise {
  /** actual − forecast, in the release's own unit (percentage points for %). */
  diff: number;
  unit: string;
  magnitude: SurpriseMagnitude;
}

/** Configurable thresholds: percentage values in points, level values relative to the forecast. */
export const SURPRISE_RULES = { pctNotable: 0.1, pctLarge: 0.3, relNotable: 0.05, relLarge: 0.15 };

export function actualVsForecast(actual: string | null, forecast: string | null, rules = SURPRISE_RULES): Surprise | null {
  const a = parseEconomicValue(actual);
  const f = parseEconomicValue(forecast);
  if (!a || !f || a.unit !== f.unit) return null;
  const diff = a.value - f.value;
  const size = a.unit === "%" ? Math.abs(diff) : Math.abs(diff) / Math.max(Math.abs(f.value), 1e-9);
  const [notable, large] = a.unit === "%" ? [rules.pctNotable, rules.pctLarge] : [rules.relNotable, rules.relLarge];
  return { diff, unit: a.unit, magnitude: size >= large - 1e-9 ? "large" : size >= notable - 1e-9 ? "notable" : "in-line" };
}

export interface CalendarEventView extends EconomicEvent {
  country: string;
  priority: { id: GoldPriorityId; label: string } | null;
  status: EventStatus;
  msTo: number;
  surprise: Surprise | null;
}

export function buildEventViews(events: EconomicEvent[], nowMs: number, opts: { feedHasActuals: boolean }): CalendarEventView[] {
  return events.map((e) => ({
    ...e,
    country: COUNTRY[e.currency] ?? e.currency,
    priority: goldPriorityOf(e),
    status: eventStatus(e, nowMs, opts),
    msTo: e.time - nowMs,
    surprise: actualVsForecast(e.actual, e.forecast),
  }));
}

export type CalendarFilter = "all" | Impact | "usd" | "today" | "upcoming";

export const CALENDAR_FILTERS: { value: CalendarFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
  { value: "usd", label: "USD" },
  { value: "today", label: "Today" },
  { value: "upcoming", label: "Upcoming" },
];

/** Calendar date in IST, e.g. "2026-11-20" — used so "today" follows the trader's clock, not UTC. */
export const istDateKey = (ms: number) => formatIST(ms, { year: "numeric", month: "2-digit", day: "2-digit" });

export function filterEvents<T extends EconomicEvent>(events: T[], filter: CalendarFilter, nowMs: number): T[] {
  switch (filter) {
    case "all":
      return events;
    case "high":
    case "medium":
    case "low":
      return events.filter((e) => e.impact === filter);
    case "usd":
      return events.filter((e) => e.currency === "USD");
    case "today": {
      const key = istDateKey(nowMs);
      return events.filter((e) => istDateKey(e.time) === key);
    }
    case "upcoming":
      return events.filter((e) => e.time > nowMs);
  }
}

/** Next upcoming events, high impact first within ties of time ordering. */
export function upcomingEvents<T extends EconomicEvent>(events: T[], nowMs: number, opts: { impact?: Impact[]; limit?: number } = {}): T[] {
  return events
    .filter((e) => e.time > nowMs && (!opts.impact || opts.impact.includes(e.impact)))
    .sort((a, b) => a.time - b.time)
    .slice(0, opts.limit ?? 5);
}
