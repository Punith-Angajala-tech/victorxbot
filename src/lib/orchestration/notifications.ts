export interface FeedAvailabilityState {
  healthy: boolean;
  everHealthy: boolean;
}

export type FeedAlertTransition = "disconnected" | "recovered";

export function feedAlertTransition(previous: FeedAvailabilityState | null, currentHealthy: boolean): FeedAlertTransition | null {
  if (!previous) return null;
  if (previous.healthy && !currentHealthy) return "disconnected";
  if (previous.everHealthy && !previous.healthy && currentHealthy) return "recovered";
  return null;
}