import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TickerItem } from "@/lib/observatory/ticker";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<TickerItem["status"], string> = { fresh: "LIVE", delayed: "DELAYED", stale: "STALE", unavailable: "SIMULATED" };
const STATUS_TONE: Record<TickerItem["status"], string> = { fresh: "text-bull", delayed: "text-warning", stale: "text-bear", unavailable: "text-muted-foreground" };

function fmt(value: number, decimals: number) {
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function Item({ item }: { item: TickerItem }) {
  const up = (item.change ?? 0) > 0;
  const down = (item.change ?? 0) < 0;
  return (
    <div className="flex shrink-0 items-center gap-4 border-r border-border/60 px-7 py-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</span>
          <span className={cn("text-[9px] font-bold tracking-widest", STATUS_TONE[item.status])}>{STATUS_LABEL[item.status]}</span>
        </div>
        <div className="num font-display text-2xl font-bold tracking-tight">
          {fmt(item.value, item.decimals)}
          <span className="ml-1 text-xs font-semibold text-muted-foreground">{item.unit}</span>
        </div>
      </div>
      <div className="text-right">
        <div className={cn("num text-sm font-semibold", up ? "text-bull" : down ? "text-bear" : "text-muted-foreground")}>
          {item.change === null ? "—" : `${up ? "▲" : down ? "▼" : "•"} ${fmt(Math.abs(item.change), item.decimals)}`}
          {item.changePct !== null && <span className="ml-1 text-xs">({item.changePct >= 0 ? "+" : ""}{item.changePct.toFixed(2)}%)</span>}
        </div>
        <div className="num text-[10px] text-muted-foreground">{item.changeLabel} · {formatIST(item.at, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</div>
        <div className="text-[10px] text-muted-foreground/80">{item.source}</div>
      </div>
    </div>
  );
}

/** Curved, perspective ribbon scrolling right→left. Pausable; static list under reduced motion. */
export function MarketRibbon({ items, pending }: { items: TickerItem[]; pending: boolean }) {
  const [paused, setPaused] = useState(false);
  return (
    <section aria-labelledby="ribbon-title" className="relative">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="ribbon-title" className="eyebrow">Market ribbon · verified sources only</h2>
        <Button variant="ghost" size="sm" onClick={() => setPaused((p) => !p)} aria-pressed={paused} disabled={items.length === 0}>
          {paused ? <Play /> : <Pause />}{paused ? "Resume" : "Pause"}
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="rounded-2xl border border-border px-4 py-5 text-sm text-muted-foreground">{pending ? "Waiting for the first verified prices…" : "No market source is currently returning data."}</p>
      ) : (
        <div className="[perspective:900px]">
          <div className="relative overflow-hidden rounded-2xl border border-border bg-card/70 shadow-[inset_0_1px_0_var(--border)] [transform:rotateX(14deg)] [transform-origin:center_bottom] [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
            <div className={cn("vx-marquee flex w-max motion-reduce:animate-none", paused && "[animation-play-state:paused]")} aria-hidden>
              {[...items, ...items].map((item, i) => <Item key={`${item.id}-${i}`} item={item} />)}
            </div>
          </div>
        </div>
      )}
      <ul className="sr-only">
        {items.map((item) => (
          <li key={item.id}>{item.label}: {fmt(item.value, item.decimals)} {item.unit}, {STATUS_LABEL[item.status]}, source {item.source}</li>
        ))}
      </ul>
    </section>
  );
}
