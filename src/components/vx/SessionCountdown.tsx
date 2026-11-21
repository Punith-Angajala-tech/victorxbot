import { Timer } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { fmtDuration } from "@/lib/format";
import { PRIMARY_SESSION, formatIST, getPrimarySession, getTradingSession } from "@/lib/session";

export function SessionCountdown({ now }: { now: number | null }) {
  if (now === null) {
    return (
      <Panel title="Primary session" icon={Timer}>
        <Skeleton className="h-28 w-full" />
      </Panel>
    );
  }
  const s = getPrimarySession(now);
  const R = 42;
  const C = 2 * Math.PI * R;
  // Before the session, the ring fills over the 21h lead-up; during it, it tracks session progress.
  const pct = s.active ? s.progress : 1 - Math.min(1, s.msToStart / (21 * 3_600_000));

  return (
    <Panel title="Primary session" icon={Timer} action={<Tag tone={s.active ? "bull" : "muted"} dot={s.active}>{s.active ? "Live window" : "Upcoming"}</Tag>}>
      <div className="flex items-center gap-5">
        <svg viewBox="0 0 100 100" className="size-28 shrink-0 -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r={R} className="fill-none stroke-muted" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r={R}
            className={s.active ? "fill-none stroke-bull" : "fill-none stroke-primary"}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - pct)}
            style={{ transition: "stroke-dashoffset 1s linear" }}
          />
        </svg>
        <div className="min-w-0 space-y-1">
          <div className="text-xs text-muted-foreground">{s.active ? "Ends in" : "Starts in"}</div>
          <div className="num font-display text-3xl font-semibold tracking-tight">{fmtDuration(s.active ? s.msToEnd! : s.msToStart)}</div>
          <div className="text-xs text-muted-foreground">{PRIMARY_SESSION.label}</div>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl bg-muted/60 px-3 py-2">
          <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Now (IST)</div>
          <div className="num mt-0.5 text-sm font-semibold">{formatIST(now, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</div>
        </div>
        <div className="rounded-xl bg-muted/60 px-3 py-2">
          <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Global session</div>
          <div className="mt-0.5 truncate text-sm font-semibold">{getTradingSession(now)}</div>
        </div>
      </div>
    </Panel>
  );
}
