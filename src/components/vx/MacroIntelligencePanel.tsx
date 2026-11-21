import { Landmark } from "lucide-react";
import { FreshnessBadge, Tag } from "./Badges";
import { Sparkline } from "./FilterChips";
import { Panel, Skeleton } from "./Panel";
import { LEAN_LABEL, type MacroFactorReading, type MacroIntelligence, type MacroLean } from "@/lib/intel/MacroIntelligenceService";
import type { MacroMarketsResult } from "@/lib/market/providers/feeds.functions";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const LEAN_TONE: Record<MacroLean, "bull" | "bear" | "warn" | "info" | "muted"> = { supportive: "bull", headwind: "bear", mixed: "warn", neutral: "info", insufficient: "muted" };

function TiltPill({ tilt }: { tilt: MacroFactorReading["tilt"] }) {
  if (tilt === null) return <Tag>No data</Tag>;
  return tilt === 1 ? <Tag tone="bull">Supportive</Tag> : tilt === -1 ? <Tag tone="bear">Headwind</Tag> : <Tag tone="info">Neutral</Tag>;
}

const day = (ms: number) => formatIST(ms, { day: "2-digit", month: "short" });

function EvidenceList({ title, items, empty }: { title: string; items: MacroFactorReading[]; empty: string }) {
  return (
    <div>
      <h3 className="eyebrow mb-1.5">{title}</h3>
      {items.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1 text-[11px]">
          {items.map((f) => (
            <li key={f.id}>
              <span className="font-medium">{f.name}:</span> <span className="text-muted-foreground">{f.reading}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MacroIntelligencePanel({ macro, markets, pending }: { macro: MacroIntelligence | null; markets: MacroMarketsResult | undefined; pending: boolean }) {
  if (!macro || pending) {
    return (
      <Panel title="USD macro intelligence" icon={Landmark}>
        <Skeleton className="h-72" />
      </Panel>
    );
  }
  const directional = macro.lean === "supportive" || macro.lean === "headwind";
  const usd = markets?.usd.rows ?? [];
  const yields = markets?.yields.rows ?? [];
  const realSeries = yields.map((r) => r.real10).filter((v): v is number => v !== null);

  return (
    <Panel title="USD macro intelligence" icon={Landmark} action={<Tag tone={LEAN_TONE[macro.lean]}>{LEAN_LABEL[macro.lean]}</Tag>}>
      <div className="space-y-5">
        <section>
          <h3 className="eyebrow mb-1">1 · Current environment</h3>
          <p className="text-sm">{macro.environment}</p>
          <div className="mt-3 flex flex-wrap gap-6 text-[11px] text-muted-foreground">
            {usd.length > 1 && (
              <div className="flex items-center gap-2">
                <Sparkline values={usd.slice(-15).map((r) => r.value)} className="text-info" />
                <span>
                  Dollar index (ECB fix)
                  <span className="num block text-foreground">
                    {usd.at(-1)!.value.toFixed(2)} · {day(usd.at(-1)!.date)}
                  </span>
                </span>
              </div>
            )}
            {realSeries.length > 1 && (
              <div className="flex items-center gap-2">
                <Sparkline values={realSeries.slice(-15)} className="text-warning" />
                <span>
                  10Y real yield
                  <span className="num block text-foreground">
                    {realSeries.at(-1)!.toFixed(2)}% · {day(yields.at(-1)!.date)}
                  </span>
                </span>
              </div>
            )}
          </div>
        </section>

        <section>
          <h3 className="eyebrow mb-2">2–3 · Factors and gold implications</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {macro.factors.map((f) => (
              <div key={f.id} className="rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{f.name}</span>
                  {f.kind === "calendar" ? <Tag tone="warn">Event risk</Tag> : <TiltPill tilt={f.tilt} />}
                </div>
                <p className="num mt-1 text-[11px]">{f.reading}</p>
                <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{f.implication}</p>
                <p className="mt-1 text-[10px] text-muted-foreground/80">
                  {f.source}
                  {f.asOf && f.kind === "market" && ` · as of ${day(f.asOf)}`}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <EvidenceList title={directional ? "4 · Supporting evidence" : "4 · Supportive factors"} items={macro.supporting} empty="None." />
          <EvidenceList title={directional ? "5 · Conflicting evidence" : "5 · Headwind factors"} items={macro.conflicting} empty="None." />
        </section>

        {macro.developments.length > 0 && (
          <section>
            <h3 className="eyebrow mb-1.5">Relevant developments</h3>
            <ul className="space-y-1 text-[11px]">
              {macro.developments.map((n) => (
                <li key={n.id} className="truncate">
                  <span className={cn("mr-1.5 font-semibold", n.reading.bull > n.reading.bear ? "text-bull" : n.reading.bear > n.reading.bull ? "text-bear" : "text-muted-foreground")}>
                    {n.reading.bull > n.reading.bear ? "▲" : n.reading.bear > n.reading.bull ? "▼" : "•"}
                  </span>
                  {n.url ? (
                    <a href={n.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {n.headline}
                    </a>
                  ) : (
                    n.headline
                  )}
                  <span className="text-muted-foreground"> · {n.source}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="eyebrow mb-1.5">6 · Upcoming high-impact (USD)</h3>
            {macro.upcoming.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">None in the published week.</p>
            ) : (
              <ul className="space-y-1 text-[11px]">
                {macro.upcoming.map((e) => (
                  <li key={e.id} className="flex justify-between gap-2">
                    <span className="truncate">{e.name}</span>
                    <span className="num shrink-0 text-muted-foreground">{formatIST(e.time, { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="eyebrow mb-1.5">7 · Data freshness &amp; reliability</h3>
            <ul className="space-y-1.5 text-[11px]">
              {macro.sources.map((s) => (
                <li key={s.name} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{s.name}</span>
                    <span className="block text-[10px] text-muted-foreground">{s.tier}</span>
                  </span>
                  <FreshnessBadge freshness={s.freshness} className="shrink-0" />
                </li>
              ))}
            </ul>
          </div>
        </section>

        <p className="text-[10px] text-muted-foreground">
          Interpretation of public data, phrased as historical tendencies. Gold's relationships with the dollar, yields and inflation can break down. Not a trading signal.
        </p>
      </div>
    </Panel>
  );
}
