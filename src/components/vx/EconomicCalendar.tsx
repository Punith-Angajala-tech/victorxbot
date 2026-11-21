import { AlertTriangle, CalendarDays } from "lucide-react";
import { ProvenanceBadge, Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import type { EconomicEvent, Impact } from "@/lib/calendar";
import { nearestHighImpact } from "@/lib/calendar";
import { fmtDuration } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const IMPACT_TONE: Record<Impact, "bear" | "warn" | "muted"> = { high: "bear", medium: "warn", low: "muted" };

export function EconomicCalendar({ events, now, source, error }: { events: EconomicEvent[] | null; now: number | null; source: string | null; error: string | null }) {
  const next = events && now !== null ? nearestHighImpact(events, now) : null;
  const warn = next && next.msTo > 0 && next.msTo <= 3 * 3_600_000;

  return (
    <Panel title="Economic calendar" icon={CalendarDays} action={events && events.length > 0 && <ProvenanceBadge provenance={events[0]!.provenance} />} bodyClassName="px-0">
      {!events || now === null ? (
        <div className="px-5">
          <Skeleton className="h-56" />
        </div>
      ) : (
        <>
          <p className="px-5 pb-3 text-[11px] text-muted-foreground">
            {source ?? "Calendar"} · USD &amp; EUR releases this week. Forecast and previous values only — the feed has no actual figures.
          </p>
          {error && (
            <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-bear/10 px-3 py-2 text-xs text-bear">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>{error} — no events substituted; the news buffer check is inactive.</span>
            </div>
          )}
          {!error && events.length === 0 && <p className="px-5 pb-3 text-xs text-muted-foreground">No USD/EUR events published for this week.</p>}
          {warn && next && (
            <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span className="font-medium">{next.event.currency} {next.event.name}</span>
              <span className="num ml-auto">in {fmtDuration(next.msTo)}</span>
            </div>
          )}
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="text-left text-[10px] tracking-wider text-muted-foreground uppercase">
                  <th className="py-2 pr-3 pl-5 font-semibold">Time (IST)</th>
                  <th className="py-2 pr-3 font-semibold">Event</th>
                  <th className="py-2 pr-3 font-semibold">Impact</th>
                  <th className="py-2 pr-3 text-right font-semibold">Prev</th>
                  <th className="py-2 pr-3 text-right font-semibold">Fcst</th>
                  <th className="py-2 pr-3 text-right font-semibold">Actual</th>
                  <th className="py-2 pr-5 text-right font-semibold">Countdown</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const msTo = e.time - now;
                  const past = msTo <= 0;
                  return (
                    <tr key={e.id} className={cn("border-t border-border", past && "opacity-55")}>
                      <td className="num py-2.5 pr-3 pl-5 whitespace-nowrap">
                        {formatIST(e.time, { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">{e.currency}</span>
                        <span className="font-medium">{e.name}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Tag tone={IMPACT_TONE[e.impact]}>{e.impact}</Tag>
                      </td>
                      <td className="num py-2.5 pr-3 text-right text-muted-foreground">{e.previous ?? "—"}</td>
                      <td className="num py-2.5 pr-3 text-right text-muted-foreground">{e.forecast ?? "—"}</td>
                      <td className="num py-2.5 pr-3 text-right font-semibold">{e.actual ?? "—"}</td>
                      <td className="num py-2.5 pr-5 text-right whitespace-nowrap">{past ? "Released" : fmtDuration(msTo)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
