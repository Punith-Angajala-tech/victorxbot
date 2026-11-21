import type { CalendarEventView } from "./EconomicCalendarService";
import type { Freshness } from "./types";

/**
 * Descriptive event-risk state. Transparent, configurable rules; the highest matching rule wins.
 * This describes scheduled-news risk only — it never produces a trade direction or signal.
 */

export type RiskLevel = "NORMAL" | "ELEVATED" | "HIGH" | "EXTREME" | "UNKNOWN";

const ORDER: RiskLevel[] = ["NORMAL", "ELEVATED", "HIGH", "EXTREME"];

export const DEFAULT_RISK_RULES = {
  /** Currencies whose high-impact releases can raise risk to any level. */
  primaryCurrencies: ["USD"] as string[],
  /** Currencies whose high-impact releases raise risk at most to ELEVATED. */
  secondaryCurrencies: ["EUR"] as string[],
  extremeBeforeMs: 15 * 60_000,
  extremeAfterMs: 15 * 60_000,
  highBeforeMs: 60 * 60_000,
  highAfterMs: 45 * 60_000,
  elevatedHighWithinMs: 4 * 3_600_000,
  elevatedMediumWithinMs: 30 * 60_000,
  /** Two or more primary high-impact releases inside this window raise ELEVATED to HIGH. */
  clusterWindowMs: 3 * 3_600_000,
  clusterCount: 2,
  /** A large actual-vs-forecast surprise this recent forces at least HIGH. */
  surpriseRecentMs: 2 * 3_600_000,
};

export type RiskRules = typeof DEFAULT_RISK_RULES;

export const RISK_RULE_TEXT = (r: RiskRules = DEFAULT_RISK_RULES): string[] => [
  `EXTREME — ${r.primaryCurrencies.join("/")} high-impact release within ${r.extremeBeforeMs / 60_000} min before or ${r.extremeAfterMs / 60_000} min after.`,
  `HIGH — ${r.primaryCurrencies.join("/")} high-impact release within ${r.highBeforeMs / 60_000} min before or ${r.highAfterMs / 60_000} min after; a large surprise in the last ${r.surpriseRecentMs / 3_600_000} h; or ${r.clusterCount}+ high-impact releases within ${r.clusterWindowMs / 3_600_000} h.`,
  `ELEVATED — high-impact release within ${r.elevatedHighWithinMs / 3_600_000} h, or medium-impact within ${r.elevatedMediumWithinMs / 60_000} min (${r.secondaryCurrencies.join("/")} capped here).`,
  "UNKNOWN — calendar unavailable, or the published schedule ends inside the next hour.",
  "NORMAL — none of the above.",
];

export interface RiskInputs {
  nowMs: number;
  events: CalendarEventView[] | null;
  calendarError: string | null;
  /** End of the provider's published schedule, if known. */
  coverageEnd: number | null;
  newsFreshness: Freshness;
}

export interface EventRisk {
  level: RiskLevel;
  reasons: string[];
  /** Monitoring caveats that do not change the level (e.g. stale news). */
  notes: string[];
  nextHigh: CalendarEventView | null;
  recentReleases: CalendarEventView[];
  surprises: CalendarEventView[];
}

const max = (a: RiskLevel, b: RiskLevel) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a);
const mins = (ms: number) => `${Math.round(Math.abs(ms) / 60_000)} min`;

export function assessEventRisk(input: RiskInputs, rules: RiskRules = DEFAULT_RISK_RULES): EventRisk {
  const notes: string[] = [];
  if (input.newsFreshness === "stale" || input.newsFreshness === "unavailable") notes.push(`News feed is ${input.newsFreshness}; headline-driven developments may be missed.`);
  if (!input.events || input.calendarError) {
    return { level: "UNKNOWN", reasons: [input.calendarError ? `Calendar unavailable: ${input.calendarError}` : "Calendar not loaded yet."], notes, nextHigh: null, recentReleases: [], surprises: [] };
  }
  const now = input.nowMs;
  const primary = (e: CalendarEventView) => rules.primaryCurrencies.includes(e.currency);
  const tracked = input.events.filter((e) => primary(e) || rules.secondaryCurrencies.includes(e.currency));
  const nextHigh = tracked.filter((e) => e.impact === "high" && e.msTo > 0).sort((a, b) => a.msTo - b.msTo)[0] ?? null;
  const recentReleases = tracked.filter((e) => e.msTo <= 0 && -e.msTo <= rules.highAfterMs && e.impact !== "low");
  const surprises = tracked.filter((e) => e.surprise?.magnitude === "large" && e.msTo <= 0 && -e.msTo <= rules.surpriseRecentMs);

  let level: RiskLevel = "NORMAL";
  const reasons: string[] = [];
  for (const e of tracked) {
    const before = e.msTo > 0;
    const d = Math.abs(e.msTo);
    const isPrimary = primary(e);
    const tag = `${e.currency} ${e.name}`;
    if (e.impact === "high" && isPrimary && ((before && d <= rules.extremeBeforeMs) || (!before && d <= rules.extremeAfterMs))) {
      level = max(level, "EXTREME");
      reasons.push(`${tag} ${before ? `in ${mins(e.msTo)}` : `released ${mins(e.msTo)} ago`}.`);
    } else if (e.impact === "high" && isPrimary && ((before && d <= rules.highBeforeMs) || (!before && d <= rules.highAfterMs))) {
      level = max(level, "HIGH");
      reasons.push(`${tag} ${before ? `in ${mins(e.msTo)}` : `released ${mins(e.msTo)} ago`}.`);
    } else if (before && ((e.impact === "high" && d <= rules.elevatedHighWithinMs) || (e.impact === "medium" && d <= rules.elevatedMediumWithinMs))) {
      level = max(level, "ELEVATED");
      reasons.push(`${tag} (${e.impact}) in ${d >= 3_600_000 ? `${(d / 3_600_000).toFixed(1)} h` : mins(d)}.`);
    }
  }
  for (const e of surprises) {
    level = max(level, "HIGH");
    reasons.push(`Large surprise: ${e.currency} ${e.name} actual ${e.actual} vs forecast ${e.forecast}.`);
  }
  const cluster = tracked.filter((e) => primary(e) && e.impact === "high" && e.msTo > 0 && e.msTo <= rules.clusterWindowMs);
  if (cluster.length >= rules.clusterCount && level === "ELEVATED") {
    level = "HIGH";
    reasons.push(`${cluster.length} high-impact releases within ${rules.clusterWindowMs / 3_600_000} h.`);
  }
  if (input.coverageEnd !== null && now + rules.highBeforeMs > input.coverageEnd) {
    return { level: "UNKNOWN", reasons: ["The published schedule ends within the hour; next week's events are not available yet.", ...reasons], notes, nextHigh, recentReleases, surprises };
  }
  if (reasons.length === 0) reasons.push(nextHigh ? `Next high-impact release is more than ${rules.elevatedHighWithinMs / 3_600_000} h away.` : "No high-impact releases remain in the published schedule.");
  return { level, reasons, notes, nextHigh, recentReleases, surprises };
}
