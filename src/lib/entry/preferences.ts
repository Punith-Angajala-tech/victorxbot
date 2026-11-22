export const ENTRY_PREFERENCES_KEY = "victorx.entry.preferences.v1";
export const ENTRY_SESSION_SEEN_KEY = "victorx.entry.seen-session.v1";
export const ENTRY_FIRST_VISIT_KEY = "victorx.entry.completed.v1";

export const INTRO_FREQUENCIES = ["every-launch", "session", "first-visit", "never"] as const;
export type IntroFrequency = (typeof INTRO_FREQUENCIES)[number];

export const GRAPHICS_PREFERENCES = ["auto", "ultra", "high", "balanced", "performance"] as const;
export type GraphicsPreference = (typeof GRAPHICS_PREFERENCES)[number];

export type MotionPreference = "system" | "reduced" | "full";

export interface EntryPreferences {
  version: 1;
  frequency: IntroFrequency;
  graphics: GraphicsPreference;
  motion: MotionPreference;
  soundEnabled: boolean;
}

export const DEFAULT_ENTRY_PREFERENCES: EntryPreferences = {
  version: 1,
  frequency: "first-visit",
  graphics: "auto",
  motion: "system",
  soundEnabled: false,
};

export interface EntryVisitState {
  seenThisDocument: boolean;
  seenThisSession: boolean;
  firstVisitComplete: boolean;
}

let entryShownThisDocument = false;

export function hasEntryShownThisDocument(): boolean {
  return entryShownThisDocument;
}

export function markEntryShownThisDocument(): void {
  entryShownThisDocument = true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeEntryPreferences(value: unknown): EntryPreferences {
  if (!isRecord(value)) return { ...DEFAULT_ENTRY_PREFERENCES };

  const frequency = value["frequency"];
  const graphics = value["graphics"];
  const motion = value["motion"];
  return {
    version: 1,
    frequency:
      typeof frequency === "string" && INTRO_FREQUENCIES.includes(frequency as IntroFrequency)
        ? (frequency as IntroFrequency)
        : DEFAULT_ENTRY_PREFERENCES.frequency,
    graphics:
      typeof graphics === "string" && GRAPHICS_PREFERENCES.includes(graphics as GraphicsPreference)
        ? (graphics as GraphicsPreference)
        : DEFAULT_ENTRY_PREFERENCES.graphics,
    motion: motion === "reduced" || motion === "full" ? motion : "system",
    soundEnabled: value["soundEnabled"] === true,
  };
}

export function parseEntryPreferences(serialized: string | null): EntryPreferences {
  if (serialized === null) return { ...DEFAULT_ENTRY_PREFERENCES };
  try {
    return normalizeEntryPreferences(JSON.parse(serialized) as unknown);
  } catch {
    return { ...DEFAULT_ENTRY_PREFERENCES };
  }
}

export function shouldShowEntry(frequency: IntroFrequency, visit: EntryVisitState): boolean {
  switch (frequency) {
    case "every-launch":
      return !visit.seenThisDocument;
    case "session":
      return !visit.seenThisDocument && !visit.seenThisSession;
    case "first-visit":
      return !visit.seenThisDocument && !visit.firstVisitComplete;
    case "never":
      return false;
  }
  return false;
}

export function loadEntryPreferences(): EntryPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_ENTRY_PREFERENCES };
  try {
    return parseEntryPreferences(window.localStorage.getItem(ENTRY_PREFERENCES_KEY));
  } catch {
    return { ...DEFAULT_ENTRY_PREFERENCES };
  }
}

export function saveEntryPreferences(value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    const normalized = normalizeEntryPreferences(value);
    window.localStorage.setItem(ENTRY_PREFERENCES_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function readEntryVisitState(): EntryVisitState {
  if (typeof window === "undefined") {
    return {
      seenThisDocument: entryShownThisDocument,
      seenThisSession: false,
      firstVisitComplete: false,
    };
  }
  try {
    return {
      seenThisDocument: entryShownThisDocument,
      seenThisSession: window.sessionStorage.getItem(ENTRY_SESSION_SEEN_KEY) === "1",
      firstVisitComplete: window.localStorage.getItem(ENTRY_FIRST_VISIT_KEY) === "1",
    };
  } catch {
    return {
      seenThisDocument: entryShownThisDocument,
      seenThisSession: false,
      firstVisitComplete: false,
    };
  }
}

export function completeEntry(frequency: IntroFrequency): void {
  markEntryShownThisDocument();
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ENTRY_SESSION_SEEN_KEY, "1");
    if (frequency === "first-visit") window.localStorage.setItem(ENTRY_FIRST_VISIT_KEY, "1");
  } catch {
    // Storage may be disabled; the entry remains usable for this page load.
  }
}
