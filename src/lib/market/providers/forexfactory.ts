import type { EconomicEvent, Impact } from "../../calendar";

export const FOREX_FACTORY_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
/** Currencies whose releases move gold most. */
export const CALENDAR_CURRENCIES = ["USD", "EUR"] as const;

const IMPACT: Record<string, Impact> = { High: "high", Medium: "medium", Low: "low" };

/**
 * Forex Factory weekly feed → calendar events (UTC ms). Holidays, other currencies and
 * rows with unparseable dates are dropped. The feed has no "actual" values.
 */
export function parseForexFactory(raw: unknown, currencies: readonly string[] = CALENDAR_CURRENCIES): EconomicEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: EconomicEvent[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const currency = String(o["country"] ?? "");
    const impact = IMPACT[String(o["impact"] ?? "")];
    const time = Date.parse(String(o["date"] ?? ""));
    const name = typeof o["title"] === "string" ? o["title"].trim() : "";
    if (!impact || !currencies.includes(currency) || !Number.isFinite(time) || !name) continue;
    const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    out.push({
      id: `${time}|${currency}|${name}`,
      name,
      currency,
      time,
      previous: text(o["previous"]),
      forecast: text(o["forecast"]),
      actual: null,
      impact,
      provenance: "live",
    });
  }
  return out.sort((a, b) => a.time - b.time);
}
