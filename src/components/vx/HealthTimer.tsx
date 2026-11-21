import { CheckCircle2, HeartPulse, XCircle } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { fmtDuration } from "@/lib/format";
import type { HealthState } from "@/lib/health";
import { cn } from "@/lib/utils";

export const COOLDOWN_OPTIONS = [1, 5, 15, 30] as const;

export function HealthTimer({
  health,
  cooldownMin,
  onCooldownChange,
}: {
  health: HealthState | null;
  cooldownMin: number;
  onCooldownChange: (m: number) => void;
}) {
  return (
    <Panel
      title="Signal health timer"
      icon={HeartPulse}
      action={health && <Tag tone={health.ready ? "bull" : "warn"} dot={health.ready}>{health.ready ? "Ready" : "Not ready"}</Tag>}
    >
      {!health ? (
        <Skeleton className="h-48" />
      ) : (
        <div className="space-y-4">
          <div>
            <div className="text-xs text-muted-foreground">Next analysis eligibility</div>
            <div className="num font-display text-3xl font-semibold tracking-tight">
              {health.cooldownRemainingMs > 0 ? fmtDuration(health.cooldownRemainingMs) : "Now"}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[10px] tracking-wider text-muted-foreground uppercase">Cooldown</div>
            <div className="flex rounded-full bg-muted p-0.5" role="radiogroup" aria-label="Cooldown duration">
              {COOLDOWN_OPTIONS.map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={cooldownMin === m}
                  onClick={() => onCooldownChange(m)}
                  className={cn(
                    "num flex-1 rounded-full py-1 text-[11px] font-semibold transition-colors",
                    cooldownMin === m ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
          <ul className="space-y-2">
            {health.checks.map((c) => (
              <li key={c.id} className="flex items-center gap-2 text-xs">
                {c.ok ? <CheckCircle2 className="size-3.5 shrink-0 text-bull" /> : <XCircle className="size-3.5 shrink-0 text-bear" />}
                <span className="font-medium">{c.label}</span>
                <span className="ml-auto text-muted-foreground capitalize">{c.detail}</span>
              </li>
            ))}
          </ul>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Readiness only confirms data and timing conditions — it is not evidence that the market is suitable.
          </p>
        </div>
      )}
    </Panel>
  );
}
