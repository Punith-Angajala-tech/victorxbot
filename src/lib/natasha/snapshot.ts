const SNAPSHOT_KEYS = new Set([
  "capturedAtUtc",
  "marketData",
  "analysis",
  "economics",
  "research",
  "validation",
  "signalHistory",
  "scheduler",
  "limitations",
]);

const MAX_DEPTH = 8;
const MAX_ARRAY_ITEMS = 48;
const MAX_OBJECT_ENTRIES = 64;
const MAX_STRING_LENGTH = 500;
const MAX_SNAPSHOT_LENGTH = 36_000;

export type SafeSnapshotValue =
  string | number | boolean | null | SafeSnapshotValue[] | { [key: string]: SafeSnapshotValue };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeValue(value: unknown, depth: number): SafeSnapshotValue | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    return value
      .replace(/\p{Cc}/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_STRING_LENGTH);
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeValue(item, depth + 1))
      .filter((item): item is SafeSnapshotValue => item !== undefined);
  }
  if (!isRecord(value)) return undefined;

  const entries: [string, SafeSnapshotValue][] = [];
  for (const [key, item] of Object.entries(value).slice(0, MAX_OBJECT_ENTRIES)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const sanitized = sanitizeValue(item, depth + 1);
    if (sanitized !== undefined) entries.push([key.slice(0, 80), sanitized]);
  }
  return Object.fromEntries(entries);
}

/** Keeps only known context sections and bounds all client-supplied values before a model call. */
export function sanitizeNatashaSnapshot(value: unknown): Record<string, SafeSnapshotValue> | null {
  if (!isRecord(value)) return null;

  const safe: Record<string, SafeSnapshotValue> = {};
  for (const key of SNAPSHOT_KEYS) {
    if (!(key in value)) continue;
    const sanitized = sanitizeValue(value[key], 0);
    if (sanitized !== undefined) safe[key] = sanitized;
  }

  if (JSON.stringify(safe).length > MAX_SNAPSHOT_LENGTH) return null;
  return safe;
}
