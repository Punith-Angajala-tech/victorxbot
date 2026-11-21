export const fmtPrice = (n: number | null | undefined, digits = 2) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtSigned = (n: number, digits = 2) => `${n >= 0 ? "+" : "−"}${fmtPrice(Math.abs(n), digits)}`;

export const fmtPct = (n: number, digits = 2) => `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(digits)}%`;

/** 1h 05m 09s style countdown. */
export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  if (h > 0) return `${h}h ${pad(m)}m ${pad(sec)}s`;
  return `${pad(m)}m ${pad(sec)}s`;
}

export function fmtAge(ms: number | null): string {
  if (ms === null) return "no data";
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
