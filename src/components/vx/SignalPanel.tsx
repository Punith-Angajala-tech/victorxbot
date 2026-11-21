import { motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Crosshair, Minus, Play, XCircle } from "lucide-react";
import { Tag } from "./Badges";
import { Panel } from "./Panel";
import { Button } from "@/components/ui/button";
import type { AnalysisResult } from "@/lib/analysis/pipeline";
import { fmtAge, fmtDuration, fmtPrice } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

export function SignalPanel({
  result,
  history,
  now,
  running,
  canRun,
  blockReason,
  onRun,
}: {
  result: AnalysisResult | null;
  history: AnalysisResult[];
  now: number | null;
  running: boolean;
  canRun: boolean;
  blockReason: string | null;
  onRun: () => void;
}) {
  const expired = result && now !== null ? now >= result.expiresAt : false;
  return (
    <Panel
      title="Signal analysis"
      icon={Crosshair}
      className="h-full"
      action={result && <Tag tone={expired ? "muted" : "info"}>{expired ? "Expired" : "Current"}</Tag>}
    >
      <div className="flex h-full flex-col gap-4">
        <div>
          <Button variant="glow" size="lg" className="w-full" onClick={onRun} disabled={running || !canRun}>
            <Play />
            {running ? "Analysing…" : "Run analysis"}
          </Button>
          <p className="mt-2 min-h-4 text-[11px] text-muted-foreground">
            {blockReason ?? "Research scenario only — no orders are placed."}
          </p>
        </div>

        {!result ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-hairline px-6 py-10 text-center">
            <Crosshair className="mb-3 size-6 text-muted-foreground" />
            <p className="text-sm font-medium">No analysis yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Run the four-layer pipeline to produce a research scenario.</p>
          </div>
        ) : (
          <motion.div key={result.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <ResultHeader result={result} />
            <div className="grid grid-cols-2 gap-2">
              <Level label="Reference" value={result.referencePrice} />
              <Level label="Risk level" value={result.riskLevel} tone="text-bear" />
              <Level label="TP1 scenario" value={result.tp1} tone="text-bull" />
              <Level label="TP2 scenario" value={result.tp2} tone="text-bull" />
            </div>
            <div className="rounded-2xl bg-muted/60 p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] tracking-wider text-muted-foreground uppercase">Illustrative model score</span>
                <span className="num text-lg font-semibold">{result.illustrativeScore}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-background">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${result.illustrativeScore}%` }} />
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                Count of aligned layers × 25. Not a win probability — no strategy here has been statistically validated.
              </p>
            </div>
            <ul className="space-y-1.5">
              {result.stages.map((s) => (
                <li key={s.name} className="flex items-start gap-2 text-xs">
                  {s.ok ? <CheckCircle2 className="mt-px size-3.5 shrink-0 text-bull" /> : <XCircle className="mt-px size-3.5 shrink-0 text-muted-foreground" />}
                  <span className="font-medium">{s.name}</span>
                  <span className="ml-auto truncate pl-2 text-right text-muted-foreground">{s.detail}</span>
                </li>
              ))}
            </ul>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-hairline pt-3 text-[11px]">
              <dt className="text-muted-foreground">Created</dt>
              <dd className="num text-right">{formatIST(result.createdAt, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST</dd>
              <dt className="text-muted-foreground">Expires in</dt>
              <dd className="num text-right">{now === null ? "—" : expired ? "Expired" : fmtDuration(result.expiresAt - now)}</dd>
              <dt className="text-muted-foreground">Data age at run</dt>
              <dd className="num text-right">{fmtAge(result.dataAgeMs)} · {result.freshness}</dd>
              <dt className="text-muted-foreground">Source</dt>
              <dd className="truncate text-right">{result.source}</dd>
            </dl>
          </motion.div>
        )}

        {history.length > 1 && (
          <div className="border-t border-hairline pt-3">
            <div className="eyebrow mb-2">Recent analyses</div>
            <ul className="space-y-1">
              {history.slice(1, 6).map((h) => (
                <li key={h.id} className="flex items-center gap-2 text-xs">
                  <DirectionIcon direction={h.direction} />
                  <span className="num font-medium">{h.id}</span>
                  <span className="num ml-auto text-muted-foreground">
                    {fmtPrice(h.referencePrice)} · {formatIST(h.createdAt, { hour: "2-digit", minute: "2-digit", hour12: false })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

function ResultHeader({ result }: { result: AnalysisResult }) {
  const tone = result.direction === "bullish" ? "text-bull" : result.direction === "bearish" ? "text-bear" : "text-muted-foreground";
  return (
    <div className="flex items-center gap-3">
      <div className={cn("flex size-10 items-center justify-center rounded-2xl bg-muted", tone)}>
        <DirectionIcon direction={result.direction} size="size-5" />
      </div>
      <div className="min-w-0">
        <div className={cn("text-sm font-semibold", tone)}>{result.classification}</div>
        <div className="num text-[11px] text-muted-foreground">
          {result.id} · {result.instrument} · {result.agreeing}/3 layers
        </div>
      </div>
    </div>
  );
}

function DirectionIcon({ direction, size = "size-3.5" }: { direction: AnalysisResult["direction"]; size?: string }) {
  if (direction === "bullish") return <ArrowUpRight className={cn(size, "text-bull")} />;
  if (direction === "bearish") return <ArrowDownRight className={cn(size, "text-bear")} />;
  return <Minus className={cn(size, "text-muted-foreground")} />;
}

function Level({ label, value, tone }: { label: string; value: number | null; tone?: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-3 py-2">
      <div className="text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className={cn("num mt-0.5 text-sm font-semibold", value === null ? "text-muted-foreground" : tone)}>{fmtPrice(value)}</div>
    </div>
  );
}
