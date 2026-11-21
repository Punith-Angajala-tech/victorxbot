import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Check, CircleAlert, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/vx/Panel";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { markNotificationRead } from "@/lib/orchestration/signals.functions";
import { formatIST } from "@/lib/session";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import type { Tables } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

type SignalRow = Tables<"signal_records">;
type NotificationRow = Tables<"signal_notifications">;
type LifecycleEvent = Tables<"signal_lifecycle_events">;

export function SignalLifecycleMonitor({
  signedIn,
  signals,
  notifications,
  events,
  feed,
  now,
  realtimeState,
}: {
  signedIn: boolean;
  signals: SignalRow[];
  notifications: NotificationRow[];
  events: LifecycleEvent[];
  feed: MarketFeedState | null;
  now: number | null;
  realtimeState: "connecting" | "connected" | "degraded" | "offline";
}) {
  const markReadFn = useServerFn(markNotificationRead);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeCount = signals.filter((signal) => signal.current_status === "ACTIVE" || signal.current_status === "UPDATED").length;
  const latest = signals[0] ?? null;
  const age = feed?.lastUpdateMs !== null && feed?.lastUpdateMs !== undefined && now !== null ? Math.max(0, now - feed.lastUpdateMs) : null;
  const monitorState = !feed?.connected ? "unavailable" : age === null || age > 5_000 ? "degraded" : "available";
  const unreadCount = notifications.filter((notification) => notification.read_at === null).length;
  const latestEvents = latest ? events.filter((event) => event.signal_id === latest.id).slice(0, 3) : [];

  const markRead = async (notification: NotificationRow) => {
    setBusyId(notification.id);
    setError(null);
    try {
      await markReadFn({ data: { id: notification.id } });
      await queryClient.invalidateQueries({ queryKey: ["signal-history"] });
    } catch {
      setError("This alert could not be updated.");
    } finally {
      setBusyId(null);
    }
  };
  const stateTone = monitorState === "available" ? "bull" : monitorState === "degraded" ? "warn" : "muted";

  return (
    <Panel title="Signal lifecycle" icon={Radio} action={<Tag tone={stateTone} dot={monitorState === "available"}>{monitorState}</Tag>}>
      {!signedIn ? (
        <p className="text-sm text-muted-foreground">Sign in to save signals and monitor their lifecycle across visits.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div><p className="text-[10px] uppercase text-muted-foreground">Active monitors</p><p className="num mt-1 text-2xl font-semibold">{activeCount}</p></div>
            <div><p className="text-[10px] uppercase text-muted-foreground">Unread alerts</p><p className="num mt-1 text-2xl font-semibold">{unreadCount}</p></div>
          </div>
          {latest ? (
            <div className="border-y border-border py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("text-sm font-semibold", latest.direction === "LONG" ? "text-bull" : latest.direction === "SHORT" ? "text-bear" : "text-muted-foreground")}>{latest.direction}</span>
                <Tag tone={latest.current_status === "ACTIVE" ? "bull" : latest.current_status === "INVALIDATED" ? "bear" : "warn"}>{latest.current_status.replaceAll("_", " ")}</Tag>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{latest.data_instrument}{latest.data_instrument.includes("PAXG") ? " proxy" : ""} · {latest.market_regime} · {latest.validation_status}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="num">{latest.reference_price === null ? "Reference unavailable" : latest.reference_price.toFixed(2)}</span>
                <ProvenanceBadge provenance={latest.provenance as "live" | "historical" | "sample" | "simulated"} />
                <span className="num text-muted-foreground">{formatIST(Date.parse(latest.analysis_at), { hour: "2-digit", minute: "2-digit", hour12: false })} IST</span>
              </div>
              {latestEvents.length > 0 && <ol className="mt-3 space-y-1 text-[11px]">{latestEvents.map((event) => <li key={event.id} className="flex gap-2"><span className="num text-muted-foreground">{formatIST(Date.parse(event.occurred_at), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span><span>{event.new_status.replaceAll("_", " ")}<span className="text-muted-foreground"> · {event.reason}</span></span></li>)}</ol>}
            </div>
          ) : <p className="border-y border-border py-4 text-sm text-muted-foreground">No saved signal history yet.</p>}
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Radio className="size-3.5" />{feed?.instrument ?? "Feed unavailable"}{age !== null ? ` · updated ${Math.round(age / 1000)}s ago` : ""} · dashboard updates {realtimeState}</div>
          {notifications.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase text-muted-foreground"><Bell className="size-3.5" />Recent alerts</div>
              <ul className="space-y-2">
                {notifications.slice(0, 4).map((notification) => (
                  <li key={notification.id} className="flex items-start gap-2 text-xs">
                    {notification.priority === "critical" ? <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-bear" /> : <Bell className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
                    <div className="min-w-0 flex-1"><p className={cn("font-medium", notification.read_at === null && "text-foreground")}>{notification.title}</p><p className="mt-0.5 text-muted-foreground">{notification.body}</p></div>
                    {notification.read_at === null && <Button variant="ghost" size="icon" aria-label="Mark alert as read" title="Mark alert as read" disabled={busyId === notification.id} onClick={() => void markRead(notification)}><Check /></Button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <p className="text-[10px] leading-relaxed text-muted-foreground">Monitoring pauses visibly when quotes are stale or disconnected. PAXG/USDT is a gold-backed token proxy, not spot XAUUSD.</p>
        </div>
      )}
    </Panel>
  );
}