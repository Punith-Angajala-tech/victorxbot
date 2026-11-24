import type { AppEvent } from "./types";

/**
 * DynamicIslandController rules (pure): dedupe by event id, merge by activity key,
 * prioritise critical failures, then running work, then recent completions; compact when idle.
 */
export interface IslandActivity {
  key: string;
  latest: AppEvent;
  startedAt: number;
  dismissed: boolean;
}

export interface IslandState {
  activities: IslandActivity[];
  seenIds: string[];
  history: AppEvent[];
}

export const ISLAND_LINGER_MS = { success: 3_500, info: 3_000, warning: 7_000, critical: 12_000 } as const;
const HISTORY_LIMIT = 30;
const SEEN_LIMIT = 300;
const ACTIVITY_LIMIT = 20;
/** Running activities with no update for this long are treated as stale and compacted. */
export const ISLAND_STALE_RUNNING_MS = 120_000;

export const EMPTY_ISLAND: IslandState = { activities: [], seenIds: [], history: [] };

export function reduceIsland(state: IslandState, event: AppEvent): IslandState {
  if (state.seenIds.includes(event.id)) return state;
  const existing = state.activities.find((activity) => activity.key === event.key);
  // Ignore out-of-order events older than what the activity already shows.
  if (existing && existing.latest.timestamp > event.timestamp) {
    return { ...state, seenIds: [event.id, ...state.seenIds].slice(0, SEEN_LIMIT) };
  }
  const activity: IslandActivity = existing
    ? { ...existing, latest: event, dismissed: false }
    : { key: event.key, latest: event, startedAt: event.timestamp, dismissed: false };
  const others = state.activities.filter((item) => item.key !== event.key);
  return {
    activities: [activity, ...others].slice(0, ACTIVITY_LIMIT),
    seenIds: [event.id, ...state.seenIds].slice(0, SEEN_LIMIT),
    history: [event, ...state.history].slice(0, HISTORY_LIMIT),
  };
}

export function dismissActivity(state: IslandState, key: string): IslandState {
  return { ...state, activities: state.activities.map((item) => (item.key === key ? { ...item, dismissed: true } : item)) };
}

/** Whether an activity should still be visible at `now`. */
export function isVisible(activity: IslandActivity, now: number): boolean {
  if (activity.dismissed) return false;
  const event = activity.latest;
  if (!event.done) return now - event.timestamp < ISLAND_STALE_RUNNING_MS;
  return now - event.timestamp < ISLAND_LINGER_MS[event.severity];
}

function rank(activity: IslandActivity): number {
  const event = activity.latest;
  if (event.severity === "critical") return 0;
  if (!event.done) return 1;
  if (event.severity === "warning") return 2;
  return 3;
}

/** Visible activities ordered by priority, newest first within a priority. */
export function visibleActivities(state: IslandState, now: number): IslandActivity[] {
  return state.activities
    .filter((activity) => isVisible(activity, now))
    .sort((a, b) => rank(a) - rank(b) || b.latest.timestamp - a.latest.timestamp);
}

export interface IslandView {
  mode: "compact" | "expanded";
  primary: IslandActivity | null;
  queued: number;
}

export function islandView(state: IslandState, now: number): IslandView {
  const visible = visibleActivities(state, now);
  const primary = visible[0] ?? null;
  return { mode: primary ? "expanded" : "compact", primary, queued: Math.max(0, visible.length - 1) };
}

/** Next time the view could change on its own (linger expiry), for scheduling a re-render. */
export function nextIslandChange(state: IslandState, now: number): number | null {
  let next: number | null = null;
  for (const activity of state.activities) {
    if (!isVisible(activity, now)) continue;
    const event = activity.latest;
    const at = event.done ? event.timestamp + ISLAND_LINGER_MS[event.severity] : event.timestamp + ISLAND_STALE_RUNNING_MS;
    next = next === null ? at : Math.min(next, at);
  }
  return next;
}
