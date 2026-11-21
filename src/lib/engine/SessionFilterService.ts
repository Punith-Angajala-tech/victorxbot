import { atr, lastValue, median } from "../analysis/indicators";
import { getMarketHours } from "../session";
import type { EngineConfig } from "./config";
import type { DataReport } from "./DataValidationService";

export interface FilterCheck {
  id: "spot-market" | "primary-window" | "spread" | "spread-atr" | "volatility-band" | "unusual-volatility" | "freshness";
  label: string;
  ok: boolean;
  detail: string;
  /** Informational checks are shown but do not block. */
  blocking: boolean;
}

export interface ActiveSession {
  id: string;
  label: string;
  active: boolean;
  liquidity: "low" | "moderate" | "high";
}

export interface SessionFilterResult {
  sessions: ActiveSession[];
  active: ActiveSession[];
  overlap: boolean;
  label: string;
  primaryWindow: { active: boolean; label: string };
  spotMarketOpen: boolean;
  checks: FilterCheck[];
  pass: boolean;
  atrRatio: number | null;
}

const hourFormatters = new Map<string, Intl.DateTimeFormat>();
/** Local decimal hour in an IANA zone — DST is handled by the zone database. */
export function localHour(ms: number, timeZone: string): number {
  let f = hourFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    hourFormatters.set(timeZone, f);
  }
  const parts = f.formatToParts(ms);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h + m / 60;
}

const inWindow = (h: number, start: number, end: number) => (start <= end ? h >= start && h < end : h >= start || h < end);

export function classifySessions(nowMs: number, cfg: EngineConfig): Pick<SessionFilterResult, "sessions" | "active" | "overlap" | "label" | "primaryWindow"> {
  const weekend = getMarketHours(nowMs).reason === "weekend";
  const sessions = cfg.session.sessions.map((s) => ({ id: s.id, label: s.label, liquidity: s.liquidity, active: !weekend && inWindow(localHour(nowMs, s.timeZone), s.startHour, s.endHour) }));
  const active = sessions.filter((s) => s.active);
  const p = cfg.session.primary;
  return {
    sessions,
    active,
    overlap: active.length > 1,
    label: weekend ? "Weekend" : active.length ? active.map((s) => s.label).join(" + ") : "Between sessions",
    primaryWindow: { active: inWindow(localHour(nowMs, p.timeZone), p.startHour, p.endHour), label: p.label },
  };
}

/** Session classification plus spread, volatility and freshness filters. */
export function evaluateSessionFilter(nowMs: number, data: DataReport, cfg: EngineConfig): SessionFilterResult {
  const s = cfg.session;
  const base = classifySessions(nowMs, cfg);
  const spotMarketOpen = getMarketHours(nowMs).open;
  const candles = data.timeframes[s.atrTimeframe].candles;
  const atrS = atr(candles, 14);
  const atrNow = lastValue(atrS);
  const med = median(atrS.slice(-100).filter((v): v is number => v !== null));
  const atrRatio = atrNow !== null && med ? atrNow / med : null;
  const c1 = data.timeframes["1m"].candles;
  const atr1 = lastValue(atr(c1, 14));
  const lastBar = c1.at(-1);
  const lastRange = lastBar ? lastBar.high - lastBar.low : null;
  const spread = data.feed.spread;
  // Thinner sessions get a tighter spread allowance; between sessions uses the tightest.
  const mult = base.active.length ? Math.max(...base.active.map((a) => cfg.session.sessions.find((x) => x.id === a.id)!.spreadMultiplier)) : Math.min(...cfg.session.sessions.map((x) => x.spreadMultiplier));
  const maxSpread = s.maxSpread * mult;

  const checks: FilterCheck[] = [
    { id: "spot-market", label: "Spot gold market", ok: spotMarketOpen, blocking: s.requireSpotMarketOpen, detail: spotMarketOpen ? "Open" : `Closed (${getMarketHours(nowMs).reason.replace("-", " ")}) — proxy prices are not spot liquidity` },
    { id: "primary-window", label: "Primary window", ok: base.primaryWindow.active, blocking: s.requirePrimaryWindow, detail: base.primaryWindow.active ? `Inside ${base.primaryWindow.label}` : `Outside ${base.primaryWindow.label}${s.requirePrimaryWindow ? "" : " (informational)"}` },
    { id: "spread", label: "Spread", ok: spread !== null && spread <= maxSpread, blocking: true, detail: spread === null ? "Unavailable" : `${spread.toFixed(2)} vs max ${maxSpread.toFixed(2)} for ${base.label}` },
    { id: "spread-atr", label: "Spread vs ATR", ok: spread !== null && atr1 !== null && spread <= s.maxSpreadAtrRatio * atr1, blocking: true, detail: spread === null || atr1 === null ? "Unavailable" : `${((spread / atr1) * 100).toFixed(1)}% of 1m ATR (max ${s.maxSpreadAtrRatio * 100}%)` },
    { id: "volatility-band", label: `ATR band (${s.atrTimeframe})`, ok: atrRatio !== null && atrRatio >= s.minAtrRatio && atrRatio <= s.maxAtrRatio, blocking: true, detail: atrRatio === null ? "Unavailable" : `${atrRatio.toFixed(2)}× median (allowed ${s.minAtrRatio}–${s.maxAtrRatio}×)` },
    { id: "unusual-volatility", label: "Unusual volatility", ok: lastRange !== null && atr1 !== null && lastRange <= s.unusualRangeAtr * atr1, blocking: true, detail: lastRange === null || atr1 === null ? "Unavailable" : `Last 1m range ${(lastRange / atr1).toFixed(2)}× ATR (max ${s.unusualRangeAtr}×)` },
    { id: "freshness", label: "Data freshness", ok: data.feed.fresh, blocking: true, detail: data.feed.tickAgeMs === null ? "No ticks" : `Last tick ${(data.feed.tickAgeMs / 1000).toFixed(1)}s ago (max ${cfg.maxTickAgeMs / 1000}s)` },
  ];
  return { ...base, spotMarketOpen, checks, pass: checks.every((c) => c.ok || !c.blocking), atrRatio };
}
