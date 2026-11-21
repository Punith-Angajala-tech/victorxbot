import { ShieldAlert } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { RISK_RULE_TEXT, type EventRisk, type RiskLevel } from "@/lib/intel/EventRiskService";
import { formatCountdown } from "@/lib/intel/EventCountdownService";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const LEVEL_STYLE: Record<RiskLevel, { tone: "bull" | "warn" | "bear" | "muted"; text: string; bar: number }> = {
  NORMAL: { tone: "bull", text: "text-bull", bar: 1 },
  ELEVATED: { tone: "warn", text: "text-warning", bar: 2 },
  HIGH: { tone: "bear", text: "text-bear", bar: 3 },
  EXTREME: { tone: "bear", text: "text-bear", bar: 4 },
  UNKNOWN: { tone: "muted", text: "text-muted-foreground", bar: 0 },
};

export function EventRiskMonitor({ risk, now }: { risk: EventRisk | null; now: number | null }) {
  if (!risk || now === null) {
    return (
      <Panel title="Event risk monitor" icon={ShieldAlert}>
        <Skeleton className="h-48" />
      </Panel>
    );
  }
  const s = LEVEL_STYLE[risk.level];
  return (
    <Panel title="Event risk monitor" icon={ShieldAlert} action={<Tag tone={s.tone} dot={risk.level === "EXTREME"}>{risk.level}</Tag>}>
      <div className="flex items-end gap-3">
        <span className={cn("font-display text-3xl font-semibold tracking-tight", s.text)}>{risk.level}</span>
        <div className="mb-2 flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= s.bar ? (s.bar >= 3 ? "bg-bear" : s.bar === 2 ? "bg-warning" : "bg-bull") : "bg-muted")} />
          ))}
        </div>
      </div>
      <ul className="mt-3 space-y-1.5 text-xs">
        {risk.reasons.slice(0, 4).map((r) => (
          <li key={r} className="flex gap-2">
            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground" />
            <span>{r}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-[11px]">
        <div>
          <dt className="text-muted-foreground">Next high-impact</dt>
          <dd className="num mt-0.5 font-medium">
            {risk.nextHigh ? (
              <>
                {formatCountdown(risk.nextHigh.time - now)}
                <span className="block truncate text-[10px] font-normal text-muted-foreground">
                  {risk.nextHigh.currency} {risk.nextHigh.name} · {formatIST(risk.nextHigh.time, { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}
                </span>
              </>
            ) : (
              "None in published week"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Recent releases · surprises</dt>
          <dd className="num mt-0.5 font-medium">
            {risk.recentReleases.length} · {risk.surprises.length}
            <span className="block text-[10px] font-normal text-muted-foreground">Surprise check needs actual figures, which the free calendar does not publish.</span>
          </dd>
        </div>
      </dl>
      {risk.notes.map((n) => (
        <p key={n} className="mt-3 rounded-lg bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
          {n}
        </p>
      ))}
      <details className="mt-3 text-[10px] text-muted-foreground">
        <summary className="cursor-pointer font-semibold text-foreground/80">Rules</summary>
        <ul className="mt-1.5 space-y-1 leading-relaxed">
          {RISK_RULE_TEXT().map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
      <p className="mt-2 text-[10px] text-muted-foreground">Describes scheduled-news risk only. It is not a trading signal.</p>
    </Panel>
  );
}
