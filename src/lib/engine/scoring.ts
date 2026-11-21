import type { Direction, LayerId, LayerOutput, LayerStatus, Observation } from "./types";

export interface Tally {
  bull: number;
  bear: number;
  total: number;
  net: number;
}

export function tally(obs: Observation[]): Tally {
  let bull = 0;
  let bear = 0;
  let total = 0;
  for (const o of obs) {
    total += o.weight;
    if (o.vote === "bullish") bull += o.weight;
    else if (o.vote === "bearish") bear += o.weight;
  }
  return { bull, bear, total, net: total === 0 ? 0 : (bull - bear) / total };
}

export function directionOf(net: number, threshold: number): Direction {
  if (net >= threshold) return "BULLISH";
  if (net <= -threshold) return "BEARISH";
  return "NEUTRAL";
}

/** Folds observations into a layer verdict. Unavailable layers carry no direction or strength. */
export function buildLayer<T>(p: {
  id: LayerId;
  name: string;
  observations: Observation[];
  dataQuality: number;
  status: LayerStatus;
  statusReason: string | null;
  threshold: number;
  method: string;
  nowMs: number;
  data: T;
}): LayerOutput<T> {
  const t = tally(p.observations);
  const available = p.status !== "UNAVAILABLE";
  const direction: Direction = available ? directionOf(t.net, p.threshold) : "UNAVAILABLE";
  const side = direction === "BULLISH" ? "bullish" : direction === "BEARISH" ? "bearish" : null;
  const supporting = side ? p.observations.filter((o) => o.vote === side) : [];
  const conflicting = side ? p.observations.filter((o) => o.vote !== side && o.vote !== "neutral") : p.observations.filter((o) => o.vote !== "neutral");
  const strength = available ? Math.abs(t.net) : 0;
  const summary = !available
    ? `Unavailable — ${p.statusReason ?? "insufficient data"}.`
    : direction === "NEUTRAL"
      ? `No directional edge (net ${(t.net * 100).toFixed(0)}% of ${t.total.toFixed(1)} evidence weight).`
      : `${direction === "BULLISH" ? "Bullish" : "Bearish"} — net ${(Math.abs(t.net) * 100).toFixed(0)}% of ${t.total.toFixed(1)} evidence weight, ${supporting.length} supporting / ${conflicting.length} conflicting.`;
  return {
    id: p.id,
    name: p.name,
    direction,
    strength,
    bullWeight: t.bull,
    bearWeight: t.bear,
    totalWeight: t.total,
    observations: p.observations,
    supporting,
    conflicting,
    dataQuality: p.dataQuality,
    status: p.status,
    statusReason: p.statusReason,
    summary,
    method: p.method,
    computedAt: p.nowMs,
    data: p.data,
  };
}

export const fx = (n: number | null | undefined, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toFixed(d));
export const r2 = (n: number) => Math.round(n * 100) / 100;

/** FNV-1a 32-bit hash, hex. Deterministic across runtimes — used for reproducible snapshot IDs. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
