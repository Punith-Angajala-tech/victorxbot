import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownRight, ArrowUpRight, CircleAlert, CircleCheck, CircleMinus, ExternalLink, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/vx/Badges";
import { useAuth } from "@/hooks/use-auth";
import { useNow } from "@/hooks/use-now";
import { recordUserSignalAction } from "@/lib/account/account.functions";
import { formatIST } from "@/lib/session";
import type { Json, Tables } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";
import { SignalOutcomeDialog } from "./SignalOutcomeDialog";

type SignalRow = Tables<"signal_records">;
type ActionRow = Tables<"user_signal_actions">;
type OutcomeRow = Tables<"signal_outcomes">;
type OutcomeEvent = Tables<"signal_outcome_events">;
type LifecycleEvent = Tables<"signal_lifecycle_events">;

function readEntryZone(value: Json | null): { low: number; high: number } | null {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const low = value["low"];
  const high = value["high"];
  return typeof low === "number" && typeof high === "number" ? { low, high } : null;
}

function targets(value: Json): number[] {
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number" && Number.isFinite(item)) : [];
}

function money(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function countdown(expiresAt: string | null, now: number | null): string {
  if (!expiresAt) return "No expiry";
  if (now === null) return "--:--";
  const seconds = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000));
  return seconds === 0 ? "Expired" : `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function eventOutcome(value: Json): string {
  if (value === null || Array.isArray(value) || typeof value !== "object") return "Outcome recorded";
  const outcome = value["outcome"];
  return typeof outcome === "string" ? outcome : "Outcome recorded";
}

export function SignalWorkflowCard({
  signal,
  action,
  outcome,
  outcomeEvents,
  lifecycleEvents = [],
  onOpenSignal,
  onRefresh,
}: {
  signal: SignalRow;
  action: ActionRow | null;
  outcome: OutcomeRow | null;
  outcomeEvents: OutcomeEvent[];
  lifecycleEvents?: LifecycleEvent[];
  onOpenSignal?: (signal: SignalRow) => void;
  onRefresh: () => void;
}) {
  const { user } = useAuth();
  const saveAction = useServerFn(recordUserSignalAction);
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const direction = signal.direction === "LONG" ? "BUY" : signal.direction === "SHORT" ? "SELL" : "NO TRADE";
  const positive = direction === "BUY";
  const tone = positive ? "text-bull" : direction === "SELL" ? "text-bear" : "text-muted-foreground";
  const zone = readEntryZone(signal.entry_zone);
  const targetsList = targets(signal.targets);
  const canSelect = (signal.current_status === "ACTIVE" || signal.current_status === "UPDATED") && (signal.expires_at === null || now === null || Date.parse(signal.expires_at) > now);
  const awaitingOutcome = action?.action === "TAKEN" && (!outcome || outcome.outcome === "UNRESOLVED");
  const generatedAt = Date.parse(signal.analysis_at);

  const chooseAction = async (choice: "TAKEN" | "SKIPPED") => {
    setBusy(true);
    setError(null);
    try {
      await saveAction({ data: { signalId: signal.id, action: choice } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["signal-workspace", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["signal-history", user?.id] }),
      ]);
      onRefresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your selection could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="glass overflow-hidden p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-md bg-muted", tone)}>
          {direction === "BUY" ? <ArrowUpRight className="size-5" /> : direction === "SELL" ? <ArrowDownRight className="size-5" /> : <CircleMinus className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("font-semibold", tone)}>{direction}</span>
            <Tag tone={signal.current_status === "ACTIVE" || signal.current_status === "UPDATED" ? "bull" : signal.current_status === "EXPIRED" ? "muted" : "warn"}>{signal.current_status.replaceAll("_", " ")}</Tag>
            <span className="num text-[10px] text-muted-foreground">{signal.timeframe} · {signal.market_regime}</span>
          </div>
          <p className="num mt-1 break-all text-[11px] text-muted-foreground">{signal.id}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{signal.instrument} · {signal.data_instrument}{signal.data_instrument.includes("PAXG") ? " gold proxy" : ""}</p>
        </div>
        <div className="flex items-center gap-2 text-right">
          <Timer className="size-4 text-muted-foreground" />
          <span className="num text-sm font-semibold">{countdown(signal.expires_at, now)}</span>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border py-4 sm:grid-cols-4">
        <Value label="Entry reference" value={money(signal.reference_price)} />
        <Value label="Entry zone" value={zone ? `${money(zone.low)} – ${money(zone.high)}` : "Unavailable"} />
        <Value label="TP1" value={money(targetsList[0] ?? null)} tone="text-bull" />
        <Value label="TP2" value={money(targetsList[1] ?? null)} tone="text-bull" />
        <Value label="Stop / invalidation" value={money(signal.invalidation_level)} tone="text-bear" />
        <Value label="Generated" value={Number.isFinite(generatedAt) ? `${formatIST(generatedAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST` : "Unavailable"} />
        <Value label="Evidence" value={`${signal.analytical_score.toFixed(1)}/100`} />
        <Value label="Validation" value={signal.validation_status} />
      </dl>

      {(action || outcome) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          {action && <span className="flex items-center gap-1.5 text-muted-foreground"><CircleCheck className="size-3.5" />{action.action} · {formatIST(Date.parse(action.selected_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST · self-reported</span>}
          {outcome && <span className={cn("num", outcome.simulated_pnl > 0 ? "text-bull" : outcome.simulated_pnl < 0 ? "text-bear" : "text-muted-foreground")}>{outcome.outcome} · {money(outcome.simulated_pnl)} simulated</span>}
        </div>
      )}

      {outcomeEvents.length > 0 && (
        <details className="mt-4 border-t border-border pt-3">
          <summary className="cursor-pointer text-xs font-medium">Outcome audit · {outcomeEvents.length} events</summary>
          <ol className="mt-3 space-y-2">
            {outcomeEvents.map((item) => (
              <li key={item.id} className="flex flex-wrap gap-x-3 text-[11px]">
                <span className="num text-muted-foreground">{formatIST(Date.parse(item.occurred_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</span>
                <span className="font-medium">{item.event_type} · {eventOutcome(item.new_outcome)}</span>
                {item.amendment_reason && <span className="text-muted-foreground">— {item.amendment_reason}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}

      {lifecycleEvents.length > 0 && (
        <details className="mt-4 border-t border-border pt-3">
          <summary className="cursor-pointer text-xs font-medium">Signal lifecycle · {lifecycleEvents.length} events</summary>
          <ol className="mt-3 space-y-2">
            {lifecycleEvents.map((event) => (
              <li key={event.id} className="grid grid-cols-[auto_1fr] gap-x-2 text-[11px]">
                <span className="num text-muted-foreground">{formatIST(Date.parse(event.occurred_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST</span>
                <span><b>{event.new_status.replaceAll("_", " ")}</b><span className="text-muted-foreground"> — {event.reason}</span></span>
              </li>
            ))}
          </ol>
        </details>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {onOpenSignal && (signal.direction === "LONG" || signal.direction === "SHORT") && (
          <Button variant="outline" size="sm" onClick={() => onOpenSignal(signal)}><ExternalLink />Open signal card</Button>
        )}
        {canSelect && !action && (
          <>
            <Button size="sm" disabled={busy} onClick={() => void chooseAction("TAKEN")}>TAKEN</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void chooseAction("SKIPPED")}>SKIPPED</Button>
          </>
        )}
        {action?.action === "TAKEN" && <SignalOutcomeDialog signalId={signal.id} currentOutcome={outcome} />}
        {action?.action === "SKIPPED" && <span className="text-xs text-muted-foreground">Skipped signals never affect the simulated wallet.</span>}
        {awaitingOutcome && <span className="text-xs text-warning">Outcome not yet recorded.</span>}
        {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-[10px] text-muted-foreground"><CircleAlert className="mt-0.5 size-3 shrink-0" />Signals are analysis only. “TAKEN” is your selection, not evidence of a trade.</p>
    </article>
  );
}

function Value({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="min-w-0"><dt className="text-[10px] uppercase text-muted-foreground">{label}</dt><dd className={cn("num mt-1 break-words text-xs font-medium", tone)}>{value}</dd></div>;
}