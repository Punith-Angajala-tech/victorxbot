import { Cpu } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import { DIRECTION_TONE } from "./SignalPanel";
import type { MarketAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import type { LayerOutput } from "@/lib/engine/types";
import { cn } from "@/lib/utils";

/** Live view of the four-layer engine on the current data. Display only — signals come from "Generate signal". */
export function AlgorithmGrid({ analysis }: { analysis: MarketAnalysis | null }) {
  return (
    <Panel title="Four-layer engine · live calculations" icon={Cpu} action={analysis && <Tag tone="muted">updates every second</Tag>}>
      {!analysis ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <ContextStrip analysis={analysis} />
          <div className="grid gap-3 sm:grid-cols-2">
            {analysis.layers.map((l) => (
              <LayerCard key={l.id} layer={l} />
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

function ContextStrip({ analysis: a }: { analysis: MarketAnalysis }) {
  const c = a.confluence;
  const tfs = a.data.timeframes;
  return (
    <div className="grid gap-2 rounded-2xl border border-border bg-muted/30 p-3 text-[11px] sm:grid-cols-3">
      <div className="min-w-0">
        <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Regime · {a.regime.timeframe}</div>
        <div className="mt-0.5 truncate font-semibold">{a.regime.regime}</div>
        <div className="truncate text-muted-foreground" title={a.regime.reason}>{a.regime.reason}</div>
      </div>
      <div className="min-w-0">
        <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Confluence</div>
        <div className="num mt-0.5 font-semibold">
          <span className="text-bull">{c.bullishScore.toFixed(1)}</span>
          <span className="text-muted-foreground"> bull · </span>
          <span className="text-bear">{c.bearishScore.toFixed(1)}</span>
          <span className="text-muted-foreground"> bear</span>
        </div>
        <div className="truncate text-muted-foreground">{c.validLayers}/4 layers valid · {a.session.label}</div>
      </div>
      <div className="min-w-0">
        <div className="text-[10px] tracking-wider text-muted-foreground uppercase">Completed bars</div>
        <div className="num mt-0.5 flex flex-wrap gap-x-2 font-semibold">
          {(["1m", "5m", "15m", "1h", "4h"] as const).map((tf) => (
            <span key={tf} className={cn(tfs[tf].status === "OK" ? "" : tfs[tf].status === "DEGRADED" ? "text-warning" : "text-muted-foreground")} title={tfs[tf].issues.join("; ") || "OK"}>
              {tf} {tfs[tf].candles.length}
            </span>
          ))}
        </div>
        <div className="truncate text-muted-foreground">Data quality {a.data.qualityScore}/100</div>
      </div>
    </div>
  );
}

function LayerCard({ layer: l }: { layer: LayerOutput }) {
  const shown = [...l.observations].sort((x, y) => y.weight - x.weight).slice(0, 5);
  return (
    <article className="rounded-2xl border border-border bg-muted/40 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="num flex size-7 items-center justify-center rounded-lg bg-primary/15 text-xs font-bold text-primary">{l.id}</span>
          <h3 className="text-sm font-semibold">{l.name}</h3>
        </div>
        <Tag tone={DIRECTION_TONE[l.direction]}>{l.direction}</Tag>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-background">
          <div className={cn("h-full rounded-full", l.direction === "BULLISH" ? "bg-bull" : l.direction === "BEARISH" ? "bg-bear" : "bg-muted-foreground")} style={{ width: `${Math.round(l.strength * 100)}%` }} />
        </div>
        <span className="num w-20 text-right text-[11px] text-muted-foreground">strength {(l.strength * 100).toFixed(0)}%</span>
      </div>
      <p className="mt-2 min-h-8 text-xs leading-relaxed text-muted-foreground">{l.status === "UNAVAILABLE" ? `Unavailable — ${l.statusReason}` : l.summary}</p>
      <ul className="mt-2 space-y-1">
        {shown.map((o) => (
          <li key={o.id} className="flex items-baseline gap-1.5 text-[11px]">
            <span className={cn("size-1.5 shrink-0 translate-y-[-1px] rounded-full", o.vote === "bullish" ? "bg-bull" : o.vote === "bearish" ? "bg-bear" : "bg-muted-foreground")} />
            <span className="truncate font-medium" title={o.detail}>{o.label}</span>
            <span className="ml-auto shrink-0 text-muted-foreground capitalize">{o.vote}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 text-[10px] text-muted-foreground">
        Data quality {(l.dataQuality * 100).toFixed(0)}% · {l.status.toLowerCase()}
      </div>
    </article>
  );
}
