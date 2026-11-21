import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Check, CircleAlert, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/vx/AppShell";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { useNow } from "@/hooks/use-now";
import { getSchedulerSettings, listSignalRecords, markNotificationRead } from "@/lib/orchestration/signals.functions";
import { formatIST } from "@/lib/session";
import { DEFAULT_SCHEDULER_SETTINGS, getSessionWindow } from "@/lib/orchestration/scheduler";
import type { Tables } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

type SignalRow = Tables<"signal_records">;
type EventRow = Tables<"signal_lifecycle_events">;
type NotificationRow = Tables<"signal_notifications">;

export const Route = createFileRoute("/signals")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Signal History" },
      { name: "description", content: "Review account-owned gold research signals, lifecycle changes, validation outcomes, and data provenance." },
      { property: "og:title", content: "VICTOR-X Signal History" },
      { property: "og:description", content: "Trace VICTOR-X signal candidates through validation, monitoring, updates, expiry, and invalidation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignalHistoryRoute,
});

function SignalHistoryRoute() {
  const { user } = useAuth();
  const now = useNow(60_000);
  const queryClient = useQueryClient();
  const getSignals = useServerFn(listSignalRecords);
  const getSettings = useServerFn(getSchedulerSettings);
  const markReadFn = useServerFn(markNotificationRead);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["signal-history", user?.id],
    queryFn: () => getSignals(),
    enabled: user !== null,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });
  const settingsQuery = useQuery({ queryKey: ["scheduler-settings", user?.id], queryFn: () => getSettings(), enabled: user !== null, staleTime: 60_000 });
  const [dateRange, setDateRange] = useState("all");
  const [direction, setDirection] = useState("all");
  const [status, setStatus] = useState("all");
  const [timeframe, setTimeframe] = useState("all");
  const [regime, setRegime] = useState("all");
  const [validation, setValidation] = useState("all");
  const [session, setSession] = useState("all");

  const filtered = useMemo(() => {
    const rows = query.data?.signals ?? [];
    return rows.filter((row) => {
      const created = Date.parse(row.analysis_at);
      const dateMatch = dateRange === "all" || (now !== null && created >= now - Number(dateRange) * 86_400_000);
      const inSession = getSessionWindow(created, settingsQuery.data ?? DEFAULT_SCHEDULER_SETTINGS).active;
      const sessionMatch = session === "all" || (session === "primary" ? inSession : !inSession);
      return dateMatch && sessionMatch && (direction === "all" || row.direction === direction) && (status === "all" || row.current_status === status) && (timeframe === "all" || row.timeframe === timeframe) && (regime === "all" || row.market_regime === regime) && (validation === "all" || row.validation_status === validation);
    });
  }, [query.data?.signals, dateRange, direction, status, timeframe, regime, validation, session, now, settingsQuery.data]);

  const markRead = async (notification: NotificationRow) => {
    setBusyAlertId(notification.id);
    setAlertError(null);
    try {
      await markReadFn({ data: { id: notification.id } });
      await queryClient.invalidateQueries({ queryKey: ["signal-history", user?.id] });
    } catch {
      setAlertError("This alert could not be updated.");
    } finally {
      setBusyAlertId(null);
    }
  };

  return (
    <AppShell>
      <main className="mx-auto max-w-[1440px] px-4 pb-12 pt-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Account history</p>
            <h1 className="mt-1 font-display text-2xl font-semibold">Signal history</h1>
            <p className="mt-1 text-sm text-muted-foreground">Immutable analysis records, with status changes stored separately.</p>
          </div>
          {user && <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw />Refresh</Button>}
        </div>

        {!user ? (
          <div className="mt-8 max-w-xl border-y border-border py-8">
            <h2 className="text-lg font-semibold">Sign in to view saved signals</h2>
            <p className="mt-2 text-sm text-muted-foreground">Signal records are private to each account. Research and validation reports remain saved in this browser.</p>
            <Button asChild className="mt-4"><Link to="/auth">Sign in</Link></Button>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Summary label="Records" value={filtered.length.toString()} />
              <Summary label="Active monitor" value={(query.data?.signals.filter((row) => row.current_status === "ACTIVE" || row.current_status === "UPDATED").length ?? 0).toString()} />
              <Summary label="Invalidated" value={(query.data?.signals.filter((row) => row.current_status === "INVALIDATED").length ?? 0).toString()} />
              <Summary label="Unread alerts" value={(query.data?.notifications.filter((row) => row.read_at === null).length ?? 0).toString()} />
            </div>

            <section className="mt-8 border-y border-border py-5" aria-labelledby="alert-history-title">
              <div className="flex items-center gap-2">
                <Bell className="size-4 text-muted-foreground" />
                <h2 id="alert-history-title" className="text-sm font-semibold">Alert history</h2>
                <span className="num text-xs text-muted-foreground">{query.data?.notifications.length ?? 0}</span>
              </div>
              {alertError && <p role="alert" className="mt-3 text-xs text-destructive">{alertError}</p>}
              {!query.data?.notifications.length ? (
                <p className="mt-3 text-sm text-muted-foreground">No alerts have been recorded.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {query.data.notifications.map((notification) => (
                    <li key={notification.id} className="flex items-start gap-3 py-3">
                      {notification.priority === "critical" || notification.priority === "high" ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-bear" /> : <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium">{notification.title}</p>
                          {notification.read_at === null && <Tag tone="info">Unread</Tag>}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{notification.body}</p>
                        <p className="num mt-1 text-[10px] text-muted-foreground">{formatIST(Date.parse(notification.created_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</p>
                      </div>
                      {notification.read_at === null && <Button variant="ghost" size="icon" aria-label="Mark alert as read" title="Mark alert as read" disabled={busyAlertId === notification.id} onClick={() => void markRead(notification)}><Check /></Button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7" aria-label="Filter signals">
              <FilterSelect label="Date" value={dateRange} onChange={setDateRange} options={[["all", "Any date"], ["1", "24 hours"], ["7", "7 days"], ["30", "30 days"]]} />
              <FilterSelect label="Direction" value={direction} onChange={setDirection} options={[["all", "Any direction"], ["LONG", "LONG"], ["SHORT", "SHORT"], ["NO TRADE", "NO TRADE"]]} />
              <FilterSelect label="Status" value={status} onChange={setStatus} options={[["all", "Any status"], ["ACTIVE", "ACTIVE"], ["UPDATED", "UPDATED"], ["INVALIDATED", "INVALIDATED"], ["EXPIRED", "EXPIRED"], ["CONDITIONALLY_APPROVED", "CONDITIONAL"], ["APPROVED_FOR_ANALYTICAL_DISPLAY", "APPROVED"], ["REJECTED", "REJECTED"], ["INSUFFICIENT EVIDENCE", "INSUFFICIENT"]]} />
              <FilterSelect label="Timeframe" value={timeframe} onChange={setTimeframe} options={[["all", "Any timeframe"], ["multi-timeframe", "Multi-timeframe"], ["1m", "1 minute"], ["5m", "5 minutes"], ["15m", "15 minutes"], ["1h", "1 hour"], ["4h", "4 hours"]]} />
              <FilterSelect label="Regime" value={regime} onChange={setRegime} options={[["all", "Any regime"], ...uniqueOptions(query.data?.signals.map((row) => row.market_regime) ?? [])]} />
              <FilterSelect label="Validation" value={validation} onChange={setValidation} options={[["all", "Any outcome"], ...uniqueOptions(query.data?.signals.map((row) => row.validation_status) ?? [])]} />
              <FilterSelect label="Session" value={session} onChange={setSession} options={[["all", "Any session"], ["primary", "Configured session"], ["outside", "Outside window"]]} />
            </div>

            {query.isLoading ? <p className="mt-8 text-sm text-muted-foreground">Loading signal history…</p> : query.error ? <p role="alert" className="mt-8 text-sm text-destructive">Signal history is temporarily unavailable.</p> : filtered.length === 0 ? (
              <div className="mt-8 border-y border-border py-10 text-center">
                <Activity className="mx-auto size-6 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">No records match these filters</p>
                <Button asChild variant="outline" className="mt-4"><Link to="/">Return to analysis</Link></Button>
              </div>
            ) : (
              <ul className="mt-6 space-y-3">
                {filtered.map((signal) => (
                  <li key={signal.id}>
                    <SignalHistoryItem signal={signal} events={query.data?.events.filter((event) => event.signal_id === signal.id) ?? []} />
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-8 text-center text-[11px] text-muted-foreground">PAXG/USDT is a gold-backed token proxy, not spot XAUUSD. Saved records describe analysis only; no orders are executed.</p>
          </>
        )}
      </main>
    </AppShell>
  );
}

function uniqueOptions(values: string[]): [string, string][] {
  return [...new Set(values)].sort().map((value) => [value, value] as [string, string]);
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return (
    <label className="grid min-w-0 gap-1 text-[10px] font-medium text-muted-foreground">
      {label}
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([optionValue, text]) => <SelectItem key={optionValue} value={optionValue}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </label>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div className="border-l border-border pl-3"><p className="text-[10px] uppercase text-muted-foreground">{label}</p><p className="num mt-1 text-xl font-semibold">{value}</p></div>;
}

function SignalHistoryItem({ signal, events }: { signal: SignalRow; events: EventRow[] }) {
  const positive = signal.direction === "LONG";
  const tone = signal.direction === "LONG" ? "text-bull" : signal.direction === "SHORT" ? "text-bear" : "text-muted-foreground";
  return (
    <article className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-md bg-muted", tone)}>
          {positive ? <ArrowUpRight className="size-5" /> : signal.direction === "SHORT" ? <ArrowDownRight className="size-5" /> : <Activity className="size-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("font-semibold", tone)}>{signal.direction}</span>
            <Tag tone={signal.current_status === "ACTIVE" ? "bull" : signal.current_status === "INVALIDATED" || signal.current_status === "REJECTED" ? "bear" : "warn"}>{signal.current_status.replaceAll("_", " ")}</Tag>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{signal.instrument} · {signal.data_instrument}{signal.data_instrument.includes("PAXG") ? " gold proxy" : ""} · {signal.timeframe} · {signal.market_regime}</p>
        </div>
        <div className="text-right">
          <p className="num text-sm font-semibold">{signal.reference_price === null ? "Unavailable" : signal.reference_price.toFixed(2)}</p>
          <p className="num text-[10px] text-muted-foreground">{formatIST(Date.parse(signal.analysis_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-[11px] text-muted-foreground">
        <span>Evidence <b className="num text-foreground">{signal.analytical_score.toFixed(1)}/100</b></span>
        <span>Validation <b className="text-foreground">{signal.validation_status}</b></span>
        <span>Engine <b className="text-foreground">{signal.strategy_version}</b></span>
        <ProvenanceBadge provenance={signal.provenance as "live" | "historical" | "sample" | "simulated"} />
      </div>
      <details className="mt-3 border-t border-border pt-3">
        <summary className="cursor-pointer text-xs font-medium">Lifecycle history · {events.length} events</summary>
        <ol className="mt-3 space-y-2">
          {events.map((event) => (
            <li key={event.id} className="grid grid-cols-[auto_1fr] gap-x-2 text-[11px]">
              <span className="num text-muted-foreground">{formatIST(Date.parse(event.occurred_at), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</span>
              <span><b>{event.new_status.replaceAll("_", " ")}</b><span className="text-muted-foreground"> — {event.reason}</span></span>
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}