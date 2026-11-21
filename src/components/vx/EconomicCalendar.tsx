import { AlertTriangle, CalendarDays, Star } from "lucide-react";
import { useState } from "react";
import { FreshnessBadge, ProvenanceBadge, Tag } from "./Badges";
import { FilterChips } from "./FilterChips";
import { Panel, Skeleton } from "./Panel";
import type { Impact } from "@/lib/calendar";
import { CALENDAR_FILTERS, filterEvents, STATUS_LABEL, type CalendarEventView, type CalendarFilter, type EventStatus } from "@/lib/intel/EconomicCalendarService";
import type { CalendarValidationReport } from "@/lib/intel/EconomicDataValidator";
import { formatCountdown } from "@/lib/intel/EventCountdownService";
import type { Freshness } from "@/lib/intel/types";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const IMPACT_TONE: Record<Impact, "bear" | "warn" | "muted"> = { high: "bear", medium: "warn", low: "muted" };
const STATUS_TONE: Record<EventStatus, "info" | "bull" | "warn" | "muted"> = { upcoming: "info", released: "bull", delayed: "warn", unavailable: "muted" };

function qualityLine(r: CalendarValidationReport | null): string | null {
  if (!r) return null;
  const rejected = r.missingFields + r.invalidTimestamps + r.invalidCurrency + r.duplicates;
  const parts = [
    r.missingFields && `${r.missingFields} missing fields`,
    r.invalidTimestamps && `${r.invalidTimestamps} bad timestamps`,
    r.invalidCurrency && `${r.invalidCurrency} unknown currency`,
    r.duplicates && `${r.duplicates} duplicates`,
  ].filter(Boolean);
  return `${r.accepted} events validated${rejected ? ` · ${rejected} rejected (${parts.join(", ")})` : " · none rejected"}`;
}

export function EconomicCalendar({
  events,
  now,
  source,
  error,
  report,
  freshness,
  retrievedAt,
  hasActuals,
}: {
  events: CalendarEventView[] | null;
  now: number | null;
  source: string | null;
  error: string | null;
  report: CalendarValidationReport | null;
  freshness: Freshness;
  retrievedAt: number | null;
  hasActuals: boolean;
}) {
  const [filter, setFilter] = useState<CalendarFilter>("all");
  const shown = events && now !== null ? filterEvents(events, filter, now) : null;
  const next = events?.find((e) => e.impact === "high" && e.msTo > 0) ?? null;
  const warn = next && next.msTo <= 3 * 3_600_000;
  const quality = qualityLine(report);

  return (
    <Panel
      title="Economic calendar"
      icon={CalendarDays}
      action={
        events && events.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <FreshnessBadge freshness={freshness} />
            <ProvenanceBadge provenance={events[0]!.provenance} />
          </div>
        ) : null
      }
      bodyClassName="px-0"
    >
      {!events && !error ? (
        <div className="px-5">
          <Skeleton className="h-56" />
        </div>
      ) : (
        <>
          <p className="px-5 pb-3 text-[11px] text-muted-foreground">
            {source ?? "Calendar"} · USD &amp; EUR releases this week
            {retrievedAt && ` · retrieved ${formatIST(retrievedAt, { hour: "2-digit", minute: "2-digit", hour12: false })} IST`}.
            {!hasActuals && " This feed publishes forecast and previous values only — actual figures are not available from it."}
          </p>
          {error && (
            <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-bear/10 px-3 py-2 text-xs text-bear">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>{error} — no events substituted{!events?.length && "; the news buffer check is inactive"}.</span>
            </div>
          )}
          {events && (
            <>
              <FilterChips
                className="px-5 pb-3"
                label="Filter events"
                value={filter}
                onChange={setFilter}
                options={CALENDAR_FILTERS.map((f) => ({ ...f, count: now !== null ? filterEvents(events, f.value, now).length : undefined }))}
              />
              {warn && next && (
                <div className="mx-5 mb-3 flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span className="font-medium">
                    {next.currency} {next.name}
                  </span>
                  <span className="num ml-auto">in {formatCountdown(next.msTo)}</span>
                </div>
              )}
              {shown && shown.length === 0 ? (
                <p className="px-5 pb-3 text-xs text-muted-foreground">
                  {events.length === 0 ? "No USD/EUR events published for this week." : "No events match this filter in the published week."}
                </p>
              ) : (
                <div className="max-h-[440px] overflow-auto">
                  <table className="w-full min-w-[820px] text-xs">
                    <thead className="sticky top-0 bg-card">
                      <tr className="text-left text-[10px] tracking-wider text-muted-foreground uppercase">
                        <th className="py-2 pr-3 pl-5 font-semibold">Time (IST)</th>
                        <th className="py-2 pr-3 font-semibold">Event</th>
                        <th className="py-2 pr-3 font-semibold">Impact</th>
                        <th className="py-2 pr-3 text-right font-semibold">Prev</th>
                        <th className="py-2 pr-3 text-right font-semibold">Fcst</th>
                        <th className="py-2 pr-3 text-right font-semibold">Actual</th>
                        <th className="py-2 pr-3 font-semibold">Status</th>
                        <th className="py-2 pr-5 text-right font-semibold">Countdown</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown?.map((e) => {
                        const past = e.msTo <= 0;
                        return (
                          <tr key={e.id} className={cn("border-t border-border", past && "opacity-55", !past && e.impact === "high" && "bg-bear/5")}>
                            <td className="num py-2.5 pr-3 pl-5 whitespace-nowrap">{formatIST(e.time, { weekday: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</td>
                            <td className="py-2.5 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold" title={e.country}>
                                  {e.currency}
                                </span>
                                <span className="font-medium">{e.name}</span>
                                {e.priority && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] text-warning" title={`Gold-priority release: ${e.priority.label}`}>
                                    <Star className="size-3 fill-current" />
                                    <span className="hidden sm:inline">{e.priority.label}</span>
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[10px] text-muted-foreground">{e.country}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <Tag tone={IMPACT_TONE[e.impact]}>{e.impact}</Tag>
                            </td>
                            <td className="num py-2.5 pr-3 text-right text-muted-foreground">{e.previous ?? "—"}</td>
                            <td className="num py-2.5 pr-3 text-right text-muted-foreground">{e.forecast ?? "—"}</td>
                            <td className="num py-2.5 pr-3 text-right font-semibold">{e.actual ?? "—"}</td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <Tag tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Tag>
                            </td>
                            <td className="num py-2.5 pr-5 text-right whitespace-nowrap">{past ? "—" : formatCountdown(e.msTo)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="px-5 pt-3 text-[10px] text-muted-foreground">
                <Star className="mr-1 inline size-3 fill-current text-warning" />
                Gold-priority US releases (CPI, PPI, payrolls, Fed, GDP, PCE, retail sales, claims, ISM, Treasury). {quality && `· ${quality}`}
              </p>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
