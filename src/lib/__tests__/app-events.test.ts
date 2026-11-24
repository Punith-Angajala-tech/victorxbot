import { describe, expect, it } from "vitest";
import { AppEventBus, createAppEvent } from "@/lib/events/bus";
import { EMPTY_ISLAND, ISLAND_LINGER_MS, islandView, reduceIsland } from "@/lib/events/island";
import { sanitizeEventText } from "@/lib/events/sanitize";

const ev = (over: Partial<Parameters<typeof createAppEvent>[0]> & { key: string }, now = 1_000) =>
  createAppEvent({ type: "t", category: "system", source: "test", title: "Work", state: "started", ...over }, now);

describe("AppEventBus + DynamicIslandController", () => {
  it("never renders the same event id twice", () => {
    const bus = new AppEventBus();
    let count = 0;
    bus.subscribe(() => (count += 1));
    bus.publish({ id: "a", key: "k", type: "t", category: "system", source: "s", title: "x", state: "info" });
    bus.publish({ id: "a", key: "k", type: "t", category: "system", source: "s", title: "x", state: "info" });
    expect(count).toBe(1);
  });

  it("merges updates of one activity by key and counts concurrent activities as queued", () => {
    let state = reduceIsland(EMPTY_ISLAND, ev({ key: "email" }, 1_000));
    state = reduceIsland(state, ev({ key: "email", state: "completed", title: "Sent" }, 1_100));
    state = reduceIsland(state, ev({ key: "feed" }, 1_200));
    expect(state.activities).toHaveLength(2);
    expect(islandView(state, 1_300).queued).toBe(1);
  });

  it("prioritises critical failures over running work", () => {
    let state = reduceIsland(EMPTY_ISLAND, ev({ key: "run" }, 1_000));
    state = reduceIsland(state, ev({ key: "gmail", state: "failed", title: "Email failed" }, 1_050));
    expect(islandView(state, 1_100).primary?.key).toBe("gmail");
  });

  it("compacts after a success lingers", () => {
    const state = reduceIsland(EMPTY_ISLAND, ev({ key: "ok", state: "completed" }, 1_000));
    expect(islandView(state, 1_000 + ISLAND_LINGER_MS.success - 1).mode).toBe("expanded");
    expect(islandView(state, 1_000 + ISLAND_LINGER_MS.success + 1).mode).toBe("compact");
  });

  it("redacts codes, tokens and password fields from event text", () => {
    expect(sanitizeEventText("Your code 482913 was sent")).not.toContain("482913");
    expect(sanitizeEventText("password: Hunter2!")).not.toContain("Hunter2");
    expect(sanitizeEventText("token eyJhbGciOi.eyJzdWIiOi.abcDEF123")).not.toContain("eyJ");
    expect(sanitizeEventText("Report 2026 ready")).toContain("2026");
  });
});
