import { AlertTriangle, CalendarDays } from "lucide-react";
import { ProvenanceBadge, Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import type { EconomicEvent, Impact } from "@/lib/calendar";
import { nearestHighImpact } from "@/lib/calendar";
import { fmtDuration } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const IMPACT_TONE: Record<Impact, "bear" | "warn" | "muted"> = { high: "bear", medium: "warn", low: "muted" };

export function EconomicCalendar({ events, now }: { events: EconomicEvent[] | null; now: number | null }) {
  const next = events && now !== null ? nearestHighImpact(events, now) : null;
  const warn = next && next.msTo > 0 && next.msTo <= 3 * 3_600_000;

  return (
    <Panel title="Economic calendar" icon={CalendarDays} action={<ProvenanceBadge provenance="sample" />} bodyClassName="px-0">
      {!events || now === null ? (
        <div className="px-5">
          <Skeleton className="h-56" />
        </div>
      ) : (
        <>
          <p className="px-5 pb-3 text-[11px] text-muted-foreground">
            Sample schedule for testing layout and news-proximity logic — not real releases. Connect Finnhub to load the live calendar.
          </p>
          {warn && next && (
            <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span className="font-medium">{next.event.currency} {next.event.name}</span>
              <span className="num ml-auto">in {fmtDuration(next.msTo)}</span>
            </div>
          )}
          <div className="overflow-x-auto">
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
