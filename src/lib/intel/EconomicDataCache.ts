/**
 * Server-side TTL cache with stale fallback, rate-limit backoff and retry.
 * Worker isolates may be recycled at any time, so this is best-effort: it cuts
 * provider calls and smooths brief outages but never pretends expired data is current.
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

interface Entry {
  value: unknown;
  storedAt: number;
}

export class EconomicDataCache {
  private entries = new Map<string, Entry>();
  private blockedUntil = new Map<string, number>();

  get<T>(key: string): { value: T; storedAt: number } | null {
    const e = this.entries.get(key);
    return e ? { value: e.value as T, storedAt: e.storedAt } : null;
  }

  set(key: string, value: unknown, nowMs: number) {
    this.entries.set(key, { value, storedAt: nowMs });
  }

  block(key: string, untilMs: number) {
    this.blockedUntil.set(key, untilMs);
  }

  isBlocked(key: string, nowMs: number): boolean {
    return (this.blockedUntil.get(key) ?? 0) > nowMs;
  }

  clear() {
    this.entries.clear();
    this.blockedUntil.clear();
  }
}

export interface RetryPolicy {
  retries: number;
  delayMs: number;
}

/** Retry network errors and 5xx responses; 4xx (including 429) are not retried. */
export async function withRetry<T>(fn: () => Promise<T>, policy: RetryPolicy = { retries: 1, delayMs: 400 }): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      const retriable = !(e instanceof HttpError) || e.status >= 500;
      if (!retriable || attempt >= policy.retries) throw e;
      attempt++;
      if (policy.delayMs > 0) await new Promise((r) => setTimeout(r, policy.delayMs * attempt));
    }
  }
}

export interface CachedResult<T> {
  value: T | null;
  /** When `value` was retrieved from the provider. */
  storedAt: number | null;
  fromCache: boolean;
  stale: boolean;
  error: string | null;
  latencyMs: number | null;
}

export interface CachedFetchOptions<T> {
  key: string;
  ttlMs: number;
  /** Oldest cache entry that may be served (marked stale) when a refresh fails. */
  maxStaleMs: number;
  rateLimitBackoffMs?: number;
  retry?: RetryPolicy;
  now?: () => number;
  load: () => Promise<T>;
}

export function describeError(e: unknown): string {
  if (e instanceof HttpError) {
    if (e.status === 401 || e.status === 403) return "credentials rejected";
    if (e.status === 429) return "rate limited";
    return `HTTP ${e.status}`;
  }
  if (e instanceof Error && e.name === "TimeoutError") return "request timed out";
  return e instanceof Error ? e.message : "request failed";
}

export async function cachedFetch<T>(cache: EconomicDataCache, opts: CachedFetchOptions<T>): Promise<CachedResult<T>> {
  const now = opts.now ?? Date.now;
  const t0 = now();
  const hit = cache.get<T>(opts.key);
  if (hit && t0 - hit.storedAt < opts.ttlMs) {
    return { value: hit.value, storedAt: hit.storedAt, fromCache: true, stale: false, error: null, latencyMs: null };
  }
  const fallback = (error: string): CachedResult<T> =>
    hit && t0 - hit.storedAt < opts.maxStaleMs
      ? { value: hit.value, storedAt: hit.storedAt, fromCache: true, stale: true, error: `${error} — showing data retrieved earlier`, latencyMs: null }
      : { value: null, storedAt: null, fromCache: false, stale: false, error, latencyMs: null };

  if (cache.isBlocked(opts.key, t0)) return fallback("rate limited, waiting before retrying");
  try {
    const value = await withRetry(opts.load, opts.retry);
    const t1 = now();
    cache.set(opts.key, value, t1);
    return { value, storedAt: t1, fromCache: false, stale: false, error: null, latencyMs: t1 - t0 };
  } catch (e) {
    if (e instanceof HttpError && e.status === 429) cache.block(opts.key, t0 + (opts.rateLimitBackoffMs ?? 5 * 60_000));
    return fallback(describeError(e));
  }
}

/** fetch() that throws HttpError on non-2xx and times out. */
export async function fetchChecked(url: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
  return res;
}
