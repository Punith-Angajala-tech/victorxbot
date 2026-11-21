import { Newspaper } from "lucide-react";
import { ProvenanceBadge } from "./Badges";
import { Panel } from "./Panel";
import { SAMPLE_NEWS, aggregateSentiment } from "@/lib/news";
import { cn } from "@/lib/utils";

export function NewsSentiment() {
  const score = aggregateSentiment(SAMPLE_NEWS);
  const pct = ((score + 1) / 2) * 100;
  return (
    <Panel title="Macro news & sentiment" icon={Newspaper} action={<ProvenanceBadge provenance="sample" />}>
      <div className="space-y-4">
        <div>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">Gold sentiment (sample)</span>
            <span className={cn("num font-semibold", score > 0.1 ? "text-bull" : score < -0.1 ? "text-bear" : "text-muted-foreground")}>
              {score >= 0 ? "+" : "−"}
              {Math.abs(score).toFixed(2)}
            </span>
          </div>
          <div className="relative mt-2 h-1.5 rounded-full bg-muted">
            <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-foreground" style={{ left: `${pct}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>Bearish</span>
            <span>Bullish</span>
          </div>
        </div>
        <ul className="space-y-2.5">
          {SAMPLE_NEWS.map((n) => (
            <li key={n.id} className="border-t border-border pt-2.5 first:border-0 first:pt-0">
              <p className="text-xs leading-snug font-medium">{n.headline}</p>
              <p className="num mt-1 text-[10px] text-muted-foreground">
                {n.category} · {n.minutesAgo}m ago · score {n.sentiment >= 0 ? "+" : "−"}
                {Math.abs(n.sentiment).toFixed(1)}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-[10px] text-muted-foreground">Placeholder items. Real headlines load once Finnhub is connected.</p>
      </div>
    </Panel>
  );
}
