import { useEffect, useReducer, useState } from "react";
import { appEvents } from "@/lib/events/bus";
import { EMPTY_ISLAND, dismissActivity, islandView, nextIslandChange, reduceIsland, type IslandState } from "@/lib/events/island";
import type { AppEvent } from "@/lib/events/types";

type Action = { type: "event"; event: AppEvent } | { type: "dismiss"; key: string };

function reducer(state: IslandState, action: Action): IslandState {
  return action.type === "event" ? reduceIsland(state, action.event) : dismissActivity(state, action.key);
}

/** DynamicIslandController hook: subscribes to the AppEventBus and schedules compaction. */
export function useDynamicIsland() {
  const [state, dispatch] = useReducer(reducer, EMPTY_ISLAND);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    for (const event of [...appEvents.history()].reverse()) dispatch({ type: "event", event });
    return appEvents.subscribe((event) => {
      dispatch({ type: "event", event });
      setNow(Date.now());
    });
  }, []);

  useEffect(() => {
    if (!now) return;
    const next = nextIslandChange(state, now);
    if (next === null) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(50, next - Date.now() + 20));
    return () => window.clearTimeout(timer);
  }, [state, now]);

  return {
    view: now ? islandView(state, now) : { mode: "compact" as const, primary: null, queued: 0 },
    history: state.history,
    dismiss: (key: string) => dispatch({ type: "dismiss", key }),
  };
}
