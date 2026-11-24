import { useEffect, useRef } from "react";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import { publishAppEvent } from "@/lib/events/bus";
import { marketFeedPhase, type FeedPhase } from "@/lib/events/market";

/** Publishes market-feed transitions (connecting → connected → stale/disconnected) to the AppEventBus. */
export function usePublishMarketEvents(feed: MarketFeedState | null, now: number | null, maxDataAgeMs: number): void {
  const last = useRef<FeedPhase | null>(null);
  const phase = marketFeedPhase(feed, now, maxDataAgeMs);
  useEffect(() => {
    if (phase === last.current) return;
    const previous = last.current;
    last.current = phase;
    const source = feed?.source ?? "MarketDataService";
    const instrument = feed?.instrument ?? "market";
    const key = "market.feed";
    if (phase === "connecting") publishAppEvent({ key, type: "market.feed.connecting", category: "market", source, title: "Connecting market feed", state: "started", description: instrument });
    else if (phase === "live") publishAppEvent({ key, type: "market.feed.connected", category: "market", source, title: previous === "stale" ? "Market data resumed" : "Market feed connected", state: "completed", description: `${instrument} · ${feed?.provenance === "live" ? "live" : "simulated"}` });
    else if (phase === "stale") publishAppEvent({ key, type: "market.feed.stale", category: "market", source, title: "Market data stale", state: "warning", description: `${instrument} has not updated recently` });
    else if (phase === "disconnected") publishAppEvent({ key, type: "market.feed.disconnected", category: "market", source, title: "Market feed disconnected", state: "failed", description: "Reconnecting automatically" });
  }, [phase, feed?.source, feed?.instrument, feed?.provenance]);
}
