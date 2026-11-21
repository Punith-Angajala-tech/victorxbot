import { Timer } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { upcomingEvents, type CalendarEventView } from "@/lib/intel/EconomicCalendarService";
import { countdownParts, formatCountdown } from "@/lib/intel/EventCountdownService";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Countdown to the next high-impact USD release. All timers derive from the dashboard's single
 * `now` tick (no per-row intervals), so there is nothing to leak and no duplicate timers.
 */
export function EventCountdown({ events, now, error }: { events: CalendarEventView[] | null; now: number | null; error: string | null }) {
  if (now === null || (!events && !error)) {
    return (
      <Panel title="Upcoming events" icon={Timer}>
        <Skeleton className="h-48" />
      </Panel>
    );
  }
  const list = events ?? [];
  const next = upcomingEvents(list.filter((e) => e.currency === "USD"), now, { impact: ["high"], limit: 1 })[0] ?? null;
  const after = upcomingEvents(list, now, { impact: ["high", "medium"], limit: 5 }).filter((e) => e.id !== next?.id).slice(0, 4);
  const p = next ? countdownParts(next.time - now) : null;

  return (
    <Panel title="Upcoming events" icon={Timer} action={next ? <Tag tone="bear">High impact</Tag> : null}>
      {!events ? (
        <p className="text-xs text-muted-foreground">Calendar unavailable — no countdown shown.</p>
      ) : !next || !p ? (
        <p className="text-xs text-muted-foreground">No high-impact USD releases remain in the published week. Forex Factory posts the next week's schedule at the weekend.</p>
      ) : (
        <>
          <p className="text-sm font-semibold">
            <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">USD</span>
            {next.name}
          </p>
          <p className="num mt-1 text-[11px] text-muted-foreground">
            {formatIST(next.time, { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST
            {next.forecast && ` · fcst ${next.forecast}`}
            {next.previous && ` · prev ${next.previous}`}
          </p>
          <div className="mt-4 grid grid-cols-4 gap-2" aria-live="off">
            {[
              ["Days", p.days],
              ["Hours", p.hours],
              ["Min", p.minutes],
              ["Sec", p.seconds],
            ].map(([label, v]) => (
              <div key={label} className={cn("rounded-xl bg-muted/60 py-2.5 text-center", next.time - now <= 30 * 60_000 && "bg-bear/12 text-bear")}>
                <div className="num font-display text-2xl font-semibold">{pad(v as number)}</div>
                <div className="text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {after.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-border pt-3">
          {after.map((e) => (
            <li key={e.id} className="flex items-center gap-2 text-xs">
              <span className={cn("size-1.5 shrink-0 rounded-full", e.impact === "high" ? "bg-bear" : "bg-warning")} />
              <span className="shrink-0 rounded bg-muted px-1 text-[10px] font-bold">{e.currency}</span>
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <span className="num shrink-0 text-muted-foreground">{formatCountdown(e.time - now)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
