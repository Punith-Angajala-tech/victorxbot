import type { MarketFeedState } from "@/hooks/use-market-feed";

export type FeedPhase = "connecting" | "live" | "stale" | "disconnected";

/** Pure classification of the feed for event publishing. */
export function marketFeedPhase(feed: Pick<MarketFeedState, "connected" | "lastUpdateMs" | "totalTicks" | "quality"> | null, now: number | null, maxDataAgeMs: number): FeedPhase {
  if (!feed) return "connecting";
  if (!feed.connected) return feed.totalTicks > 0 ? "disconnected" : "connecting";
  if (feed.lastUpdateMs === null || now === null) return "connecting";
  return now - feed.lastUpdateMs > maxDataAgeMs ? "stale" : "live";
}
