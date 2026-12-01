export type SignalMode = "STANDARD" | "SCALPER";
export const SIGNAL_MODE_KEY = "vx.signal-mode";

export function parseSignalMode(raw: string | null): SignalMode {
  return raw === "SCALPER" ? "SCALPER" : "STANDARD";
}

export function readSignalMode(): SignalMode {
  try { return parseSignalMode(window.localStorage.getItem(SIGNAL_MODE_KEY)); } catch { return "STANDARD"; }
}

export function writeSignalMode(mode: SignalMode): void {
  try { window.localStorage.setItem(SIGNAL_MODE_KEY, mode); } catch { /* storage unavailable — mode resets on reload */ }
}
