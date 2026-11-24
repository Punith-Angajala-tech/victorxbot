import { lazy, type ComponentType } from "react";

/**
 * After the app is updated, an already-open tab can ask for a page part that no longer
 * exists. These helpers recognise that case and reload the page once (guarded against
 * loops) instead of leaving a blank screen.
 */
const KEY = "vx-chunk-reload-at";
const WINDOW_MS = 30_000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : typeof error === "string" ? error : "";
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading (CSS )?chunk [\w-]+ failed|ChunkLoadError/i.test(message);
}

/** Returns true when a reload was started; false when one already happened recently. */
export function reloadOnceForChunkError(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(KEY) ?? "0");
    if (Date.now() - last < WINDOW_MS) return false;
    window.sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage blocked: still reload once per page life.
    if ((window as Window & { __vxChunkReload?: boolean }).__vxChunkReload) return false;
    (window as Window & { __vxChunkReload?: boolean }).__vxChunkReload = true;
  }
  window.location.reload();
  return true;
}

/** Dynamic import with one quick retry, then a guarded reload, then the original error. */
export async function importWithRecovery<T>(factory: () => Promise<T>): Promise<T> {
  try {
    return await factory();
  } catch (first) {
    if (!isChunkLoadError(first)) throw first;
    await new Promise((resolve) => setTimeout(resolve, 400));
    try {
      return await factory();
    } catch (second) {
      if (isChunkLoadError(second) && reloadOnceForChunkError()) return new Promise<T>(() => {});
      throw second;
    }
  }
}

/** React.lazy that recovers from stale page parts after an update. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors React.lazy's own constraint
export function lazyWithRecovery<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy<T>(() => importWithRecovery(factory));
}
