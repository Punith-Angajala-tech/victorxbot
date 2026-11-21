import { Gauge } from "lucide-react";
import { Tag } from "./Badges";
import { Panel, Skeleton } from "./Panel";
import type { RegimeData, VolatilityClass } from "@/lib/analysis/algorithms";
import { cn } from "@/lib/utils";

const CLASSES: VolatilityClass[] = ["low", "normal", "high", "extreme"];
const TONE: Record<VolatilityClass, "muted" | "bull" | "warn" | "bear"> = { low: "muted", normal: "bull", high: "warn", extreme: "bear" };
const BAR: Record<VolatilityClass, string> = { low: "bg-muted-foreground", normal: "bg-bull", high: "bg-warning", extreme: "bg-bear" };

export function VolatilityCard({ regime, price }: { regime: RegimeData | null; price: number | null }) {
  const v = regime?.volatility ?? null;
  return (
    <Panel title="Market volatility" icon={Gauge} action={v && <Tag tone={TONE[v]}>{v}</Tag>}>
      {!regime || price === null ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="space-y-3">
          <div className="flex items-baseline gap-2">
            <span className="num font-display text-3xl font-semibold">{regime.atr14?.toFixed(2) ?? "—"}</span>
            <span className="text-xs text-muted-foreground">ATR(14) · 1m</span>
          </div>
          <div className="flex gap-1">
            {CLASSES.map((c) => (
              <div key={c} className="flex-1">
                <div className={cn("h-1.5 rounded-full", v === c ? BAR[c] : "bg-muted")} />
                <div className={cn("mt-1 text-center text-[10px] capitalize", v === c ? "text-foreground" : "text-muted-foreground")}>{c}</div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-muted/60 px-3 py-2">
              <div className="text-[10px] tracking-wider text-muted-foreground uppercase">vs 2h median</div>
              <div className="num mt-0.5 text-sm font-semibold">{regime.atrRatio?.toFixed(2) ?? "—"}×</div>
            </div>
            <div className="rounded-xl bg-muted/60 px-3 py-2">
              <div className="text-[10px] tracking-wider text-muted-foreground uppercase">ATR % price</div>
              <div className="num mt-0.5 text-sm font-semibold">{regime.atr14 ? ((regime.atr14 / price) * 100).toFixed(3) : "—"}%</div>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
