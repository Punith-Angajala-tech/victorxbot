import { useEffect, useState } from "react";
import { appEvents } from "@/lib/events/bus";
import type { AppEvent } from "@/lib/events/types";

/** Recent app events (newest first). Empty until mount — avoids SSR mismatches. */
export function useAppEvents(limit = 50): AppEvent[] {
  const [events, setEvents] = useState<AppEvent[]>([]);
  useEffect(() => {
    setEvents(appEvents.history().slice(0, limit));
    return appEvents.subscribe(() => setEvents(appEvents.history().slice(0, limit)));
  }, [limit]);
  return events;
}
