export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** True once the target time has passed. */
  elapsed: boolean;
}

/** Split a millisecond distance into whole d/h/m/s. Negative distances report `elapsed` with the time since. */
export function countdownParts(ms: number): CountdownParts {
  const elapsed = ms <= 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  return { days: Math.floor(s / 86_400), hours: Math.floor((s % 86_400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60, elapsed };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2d 04h 05m" beyond a day (seconds dropped), "04h 05m 09s" within a day, "05m 09s" within an hour. */
export function formatCountdown(ms: number): string {
  const p = countdownParts(ms);
  if (p.days > 0) return `${p.days}d ${pad(p.hours)}h ${pad(p.minutes)}m`;
  if (p.hours > 0) return `${pad(p.hours)}h ${pad(p.minutes)}m ${pad(p.seconds)}s`;
  return `${pad(p.minutes)}m ${pad(p.seconds)}s`;
}
