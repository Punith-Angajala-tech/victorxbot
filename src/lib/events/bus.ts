import { sanitizeEventText } from "./sanitize";
import type { AppEvent, AppEventInput, AppEventSeverity, AppEventState } from "./types";

type Listener = (event: AppEvent) => void;

function defaultSeverity(state: AppEventState): AppEventSeverity {
  if (state === "failed") return "critical";
  if (state === "warning") return "warning";
  if (state === "completed") return "success";
  return "info";
}

let counter = 0;
function nextId(): string {
  counter += 1;
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${counter}`;
  return `evt_${random}`;
}

/** Normalizes and sanitizes an event input. Pure apart from id/time defaults. */
export function createAppEvent(input: AppEventInput, now: number = Date.now()): AppEvent {
  const description = input.description ? sanitizeEventText(input.description) : undefined;
  return {
    id: input.id ?? nextId(),
    key: input.key,
    type: input.type,
    category: input.category,
    source: input.source,
    title: sanitizeEventText(input.title, 60),
    ...(description ? { description } : {}),
    state: input.state,
    severity: input.severity ?? defaultSeverity(input.state),
    ...(input.stage ? { stage: input.stage } : {}),
    timestamp: input.timestamp ?? now,
    done: input.done ?? (input.state === "completed" || input.state === "failed" || input.state === "info" || input.state === "warning"),
  };
}

/**
 * In-memory publish/subscribe bus. Browser-only singleton (`appEvents`); services publish,
 * the Dynamic Island and Observatory subscribe. Keeps a bounded recent-history buffer.
 */
export class AppEventBus {
  private listeners = new Set<Listener>();
  private recent: AppEvent[] = [];
  private seen = new Set<string>();

  constructor(private readonly historyLimit = 100) {}

  publish(input: AppEventInput): AppEvent | null {
    const event = createAppEvent(input);
    if (this.seen.has(event.id)) return null;
    this.seen.add(event.id);
    this.recent = [event, ...this.recent].slice(0, this.historyLimit);
    if (this.seen.size > this.historyLimit * 4) this.seen = new Set(this.recent.map((item) => item.id));
    for (const listener of this.listeners) listener(event);
    return event;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  history(): AppEvent[] {
    return this.recent;
  }
}

export const appEvents = new AppEventBus();

/** Publish helper — safe to call during SSR (no-op on the server). */
export function publishAppEvent(input: AppEventInput): AppEvent | null {
  if (typeof window === "undefined") return null;
  return appEvents.publish(input);
}
