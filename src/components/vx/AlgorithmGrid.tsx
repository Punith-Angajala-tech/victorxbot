import { Cpu } from "lucide-react";
import { Tag, toneText } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import type { Layers } from "@/lib/analysis/pipeline";
import type { Bias } from "@/lib/analysis/types";
import { cn } from "@/lib/utils";

const BIAS_TONE: Record<Bias, "bull" | "bear" | "muted"> = { bullish: "bull", bearish: "bear", neutral: "muted" };

export function AlgorithmGrid({ layers }: { layers: Layers | null }) {
  return (
    <Panel title="Four-layer pipeline · live calculations" icon={Cpu}>
      {!layers ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {[layers.A, layers.B, layers.C, layers.D].map((l) => (
            <article key={l.id} className="rounded-2xl border border-border bg-muted/40 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="num flex size-7 items-center justify-center rounded-lg bg-primary/15 text-xs font-bold text-primary">{l.id}</span>
                  <h3 className="text-sm font-semibold">{l.name}</h3>
                </div>
                {l.id === "A" ? (
                  <Tag tone={l.pass ? "bull" : "warn"}>{l.pass ? "Pass" : "Filter"}</Tag>
                ) : (
                  <Tag tone={BIAS_TONE[l.bias]}>{l.bias}</Tag>
                )}
              </div>
              <p className="mt-2 min-h-8 text-xs leading-relaxed text-muted-foreground">{l.summary}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
                {l.metrics.map((m) => (
                  <div key={m.label} className="flex items-baseline justify-between gap-2 text-[11px]">
                    <dt className="truncate text-muted-foreground">{m.label}</dt>
                    <dd className={cn("num shrink-0 font-semibold capitalize", m.tone && toneText[m.tone])}>{m.value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
