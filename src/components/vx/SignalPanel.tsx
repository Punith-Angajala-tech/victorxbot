import { motion } from "framer-motion";
import type { ResearchEvidence } from "@/lib/quant/integration";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown, CircleSlash, Crosshair, MinusCircle, Play, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { ProvenanceBadge, Tag } from "./Badges";
import { Panel } from "./Panel";
import { Button } from "@/components/ui/button";
import { DEFAULT_CONFIG } from "@/lib/engine/config";
import type { SignalAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import type { ValidationStatus } from "@/lib/engine/SignalValidationEngine";
import type { Direction, LayerOutput } from "@/lib/engine/types";
import type { SignalLifecycleStatus } from "@/lib/orchestration/types";
import { fmtPrice } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<ValidationStatus, "bull" | "bear" | "warn" | "muted"> = {
  VALIDATED: "bull",
  REJECTED: "muted",
  "INSUFFICIENT DATA": "warn",
  "CONFLICTING EVIDENCE": "warn",
};

function ResearchEvidenceBox({ evidence: e }: { evidence: ResearchEvidence }) {
  return (
    <div className="rounded-2xl border border-hairline bg-muted/30 p-3 text-[11px]" aria-label="Research model evidence">
      <div className="flex items-center gap-2">
        <span className="font-semibold">Research model evidence</span>
        <Tag tone={e.status === "provided" ? "info" : "warn"}>{e.status === "provided" ? "supplementary" : "not used"}</Tag>
      </div>
      <p className="mt-1 text-muted-foreground">
        {e.label} v{e.version} · {e.timeframe}
        {e.status === "provided" && e.probabilityUp !== null ? ` · model P(up) ${(e.probabilityUp * 100).toFixed(1)}% → ${e.direction?.toLowerCase()}` : ` · ${e.reason}`}
      </p>
      <p className="mt-1 text-[10px] text-muted-foreground">Shown for context only — it does not change the four-layer score, thresholds or decision.</p>
    </div>
  );
}

export const DIRECTION_TONE: Record<Direction, "bull" | "bear" | "muted" | "warn"> = { BULLISH: "bull", BEARISH: "bear", NEUTRAL: "muted", UNAVAILABLE: "warn" };

export function SignalPanel({
  result,
  history,
  running,
  canRun,
  blockReason,
  onRun,
  lifecycleStatus,
  research = null,
}: {
  result: SignalAnalysis | null;
  history: SignalAnalysis[];
  running: boolean;
  canRun: boolean;
  blockReason: string | null;
  onRun: () => void;
  lifecycleStatus: SignalLifecycleStatus | null;
  research?: ResearchEvidence | null;
}) {
  const lifecycleTone = lifecycleStatus === "ACTIVE" || lifecycleStatus === "APPROVED_FOR_ANALYTICAL_DISPLAY" ? "bull" : lifecycleStatus === "INVALIDATED" || lifecycleStatus === "REJECTED" ? "bear" : "warn";
  return (
    <Panel title="Signal analysis" icon={Crosshair} className="h-full" action={result && <div className="flex items-center gap-1.5"><Tag tone={STATUS_TONE[result.validation.status]}>{result.validation.status}</Tag>{lifecycleStatus && <Tag tone={lifecycleTone}>{lifecycleStatus.replaceAll("_", " ")}</Tag>}</div>}>
      <div className="flex h-full flex-col gap-4">
        <div>
          <Button variant="glow" size="lg" className="w-full" onClick={onRun} disabled={running || !canRun}>
            <Play />
            {running ? "Analysing…" : "Generate signal"}
          </Button>
          <p className="mt-2 min-h-4 text-[11px] text-muted-foreground">{blockReason ?? "Rules decide the outcome — NO TRADE unless every condition holds. No orders are placed."}</p>
        </div>
        {research && <ResearchEvidenceBox evidence={research} />}

        {!result ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-hairline px-6 py-10 text-center">
            <Crosshair className="mb-3 size-6 text-muted-foreground" />
            <p className="text-sm font-medium">No analysis yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Generate a signal to run the four-layer engine on the current data snapshot.</p>
          </div>
        ) : (
          <motion.div key={result.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <SignalHeader result={result} />
            {result.signal !== "NO TRADE" && result.levels ? <LevelGrid result={result} /> : <NoTradeReasons result={result} />}
            <ScoreTiles result={result} />
            <div className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              {result.explanation.map((e) => (
                <p key={e}>{e}</p>
              ))}
            </div>
            <div className="space-y-2">
              <Disclosure title="Four-layer analysis breakdown">
                <div className="space-y-3">
                  {result.analysis.layers.map((l) => (
                    <LayerBreakdown key={l.id} layer={l} />
                  ))}
                </div>
              </Disclosure>
              <Disclosure title="How the score was calculated">
                <ScoreTable result={result} />
              </Disclosure>
              <Disclosure title="Decision rules & validation checks">
                <CheckList title="Decision rules" items={result.decision.conditions.map((c) => ({ key: c.id, ok: c.ok, label: c.label, detail: c.detail }))} />
                <CheckList title="Independent validation" items={result.validation.checks.map((c) => ({ key: c.id, ok: c.ok, label: c.label, detail: c.detail }))} />
              </Disclosure>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-t border-hairline pt-3 text-[11px]">
              <dt className="text-muted-foreground">Analysis time</dt>
              <dd className="num text-right">{formatIST(result.createdAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST</dd>
              <dt className="text-muted-foreground">Data source</dt>
              <dd className="truncate text-right" title={result.source}>{result.source}</dd>
              <dt className="text-muted-foreground">Data status</dt>
              <dd className="flex items-center justify-end gap-1.5 text-right">
                <ProvenanceBadge provenance={result.provenance} />
                <span className="truncate">{result.dataStatus.split(" · ").slice(1).join(" · ")}</span>
              </dd>
              <dt className="text-muted-foreground">Historical performance</dt>
              <dd className="text-right text-muted-foreground">Not measured — no out-of-sample record</dd>
              <dt className="text-muted-foreground">Snapshot</dt>
              <dd className="num truncate text-right text-muted-foreground">{result.snapshotHash} · engine {result.engineVersion}</dd>
            </dl>
          </motion.div>
        )}

        {history.length > 1 && (
          <div className="border-t border-hairline pt-3">
            <div className="eyebrow mb-2">Recent analyses</div>
            <ul className="space-y-1">
              {history.slice(1, 6).map((h) => (
                <li key={h.id} className="flex items-center gap-2 text-xs">
                  <OutcomeIcon outcome={h.signal} />
                  <span className="font-medium">{h.signal}</span>
                  <span className="num truncate text-muted-foreground">{h.id}</span>
                  <span className="num ml-auto shrink-0 text-muted-foreground">
                    {fmtPrice(h.analysis.reference)} · {formatIST(h.createdAt, { hour: "2-digit", minute: "2-digit", hour12: false })}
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

function OutcomeIcon({ outcome, size = "size-3.5" }: { outcome: SignalAnalysis["signal"]; size?: string }) {
  if (outcome === "LONG") return <ArrowUpRight className={cn(size, "text-bull")} />;
  if (outcome === "SHORT") return <ArrowDownRight className={cn(size, "text-bear")} />;
  return <CircleSlash className={cn(size, "text-muted-foreground")} />;
}

function SignalHeader({ result }: { result: SignalAnalysis }) {
  const tone = result.signal === "LONG" ? "text-bull" : result.signal === "SHORT" ? "text-bear" : "text-muted-foreground";
  return (
    <div className="flex items-center gap-3">
      <div className={cn("flex size-11 items-center justify-center rounded-2xl bg-muted", tone)}>
        <OutcomeIcon outcome={result.signal} size="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground">{result.dataInstrument === "XAUUSD" ? "XAUUSD" : `${result.dataInstrument} · gold proxy`}</span>
          <span className={cn("font-display text-lg font-semibold tracking-tight", tone)}>{result.signal}</span>
        </div>
        <div className="num truncate text-[11px] text-muted-foreground">
          {result.id}{result.dataInstrument !== "XAUUSD" && " · XAUUSD research target"}
        </div>
      </div>
    </div>
  );
}

function LevelGrid({ result }: { result: SignalAnalysis }) {
  const l = result.levels!;
  const items: { label: string; value: ReactNode; tone?: string; title?: string }[] = [
    { label: "Reference", value: fmtPrice(l.reference) },
    { label: "Entry zone", value: l.entryZone ? `${fmtPrice(l.entryZone.low)}–${fmtPrice(l.entryZone.high)}` : "—" },
    { label: "Target 1", value: fmtPrice(l.target1?.price), tone: "text-bull", title: l.target1?.method ?? "" },
    { label: "Target 2", value: fmtPrice(l.target2?.price), tone: "text-bull", title: l.target2?.method ?? "" },
    { label: "Invalidation", value: fmtPrice(l.invalidation?.price), tone: "text-bear", title: l.invalidation?.method ?? "" },
    { label: "Risk : reward", value: l.riskReward === null ? "—" : `1 : ${l.riskReward.toFixed(2)}` },
  ];
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {items.map((i) => (
          <div key={i.label} className="rounded-xl bg-muted/60 px-3 py-2" title={i.title}>
            <div className="text-[10px] tracking-wider text-muted-foreground uppercase">{i.label}</div>
            <div className={cn("num mt-0.5 text-sm font-semibold", i.tone)}>{i.value}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
        Analytical reference levels, not orders. T1: {l.target1?.method}. Invalidation: {l.invalidation?.method}.
      </p>
    </div>
  );
}

function NoTradeReasons({ result }: { result: SignalAnalysis }) {
  const failedChecks = result.validation.checks.filter((c) => c.ok === false);
  const reasons = result.decision.failed.length ? result.decision.failed.map((f) => ({ key: f.id, label: f.label, detail: f.detail })) : failedChecks.map((c) => ({ key: c.id, label: c.label, detail: c.detail }));
  return (
    <div className="rounded-2xl border border-hairline bg-muted/40 p-3">
      <div className="eyebrow mb-2">Why no valid signal</div>
      <ul className="space-y-1.5">
        {reasons.map((r) => (
          <li key={r.key} className="flex gap-2 text-xs">
            <XCircle className="mt-px size-3.5 shrink-0 text-bear" />
            <span>
              <span className="font-medium">{r.label}</span>
              <span className="text-muted-foreground"> — {r.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScoreTiles({ result }: { result: SignalAnalysis }) {
  const min = DEFAULT_CONFIG.decision.minEvidenceScore;
  const score = result.evidenceScore;
  const lean = result.candidate === "LONG" ? "bullish" : result.candidate === "SHORT" ? "bearish" : "no side";
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="col-span-2 rounded-2xl bg-muted/60 p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[10px] tracking-wider text-muted-foreground uppercase">Directional evidence score · {lean}</span>
          <span className="num text-lg font-semibold">
            {score.toFixed(1)}
            <span className="text-xs text-muted-foreground">/100</span>
          </span>
        </div>
        <div className="relative mt-2 h-1.5 rounded-full bg-background">
          <div className={cn("h-full rounded-full transition-all", result.candidate === "SHORT" ? "bg-bear" : result.candidate === "LONG" ? "bg-bull" : "bg-muted-foreground")} style={{ width: `${Math.min(100, score)}%` }} />
          <div className="absolute -top-1 h-3.5 w-px bg-foreground/60" style={{ left: `${min}%` }} title={`Threshold ${min}`} />
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">Weighted layer evidence, threshold {min}. A research score — not a probability of success.</p>
      </div>
      <Tile label="Layer agreement" value={`${result.layerAgreement.agreeing} of ${result.layerAgreement.valid}`} sub={`${result.layerAgreement.valid}/4 layers valid`} />
      <Tile label="Data quality" value={`${result.dataQualityScore}/100`} sub={result.analysis.data.warnings[0] ?? "No data warnings"} />
      <Tile label="Market regime" caps value={result.regime.regime.toLowerCase()} sub={`${result.regime.timeframe} · ${result.regime.volatility ?? "—"} volatility`} className="col-span-2" />
    </div>
  );
}

function Tile({ label, value, sub, className, caps }: { label: string; value: string; sub: string; className?: string; caps?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-xl bg-muted/60 px-3 py-2", className)}>
      <div className="text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className={cn("num mt-0.5 truncate text-sm font-semibold", caps && "capitalize")}>{value}</div>
      <div className="truncate text-[10px] text-muted-foreground" title={sub}>{sub}</div>
    </div>
  );
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-2xl border border-hairline bg-muted/30">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 px-3 pb-3">{children}</div>
    </details>
  );
}

export function LayerBreakdown({ layer: l }: { layer: LayerOutput }) {
  return (
    <div className="rounded-xl bg-background/40 p-2.5">
      <div className="flex items-center gap-2">
        <span className="num flex size-5 items-center justify-center rounded-md bg-primary/15 text-[10px] font-bold text-primary">{l.id}</span>
        <span className="text-xs font-semibold">{l.name}</span>
        <Tag tone={DIRECTION_TONE[l.direction]} className="ml-auto">
          {l.direction}
        </Tag>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{l.summary}</p>
      <div className="mt-1 text-[10px] text-muted-foreground">
        Data quality {(l.dataQuality * 100).toFixed(0)}% · {l.status.toLowerCase()}
        {l.statusReason && l.status !== "UNAVAILABLE" ? ` · ${l.statusReason}` : ""}
      </div>
      {l.observations.length > 0 && (
        <ul className="mt-2 space-y-1">
          {l.observations.map((o) => (
            <li key={o.id} className="flex gap-1.5 text-[11px]">
              <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", o.vote === "bullish" ? "bg-bull" : o.vote === "bearish" ? "bg-bear" : "bg-muted-foreground")} />
              <span className="min-w-0">
                <span className="font-medium">{o.label}</span>
                <span className="text-muted-foreground"> · {o.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScoreTable({ result }: { result: SignalAnalysis }) {
  const c = result.analysis.confluence;
  return (
    <div className="space-y-2">
      <table className="w-full text-[11px]">
        <thead className="text-muted-foreground">
          <tr className="text-left">
            <th className="py-1 font-medium">Layer</th>
            <th className="py-1 text-right font-medium">Weight</th>
            <th className="py-1 text-right font-medium">Strength</th>
            <th className="py-1 text-right font-medium">Bull</th>
            <th className="py-1 text-right font-medium">Bear</th>
          </tr>
        </thead>
        <tbody className="num">
          {c.contributions.map((x) => (
            <tr key={x.id} className={cn("border-t border-hairline", !x.valid && "text-muted-foreground")}>
              <td className="py-1">L{x.id} {x.valid ? x.direction.toLowerCase() : "unavailable"}</td>
              <td className="py-1 text-right">{x.valid ? `${(x.normalizedWeight * 100).toFixed(1)}%` : "—"}</td>
              <td className="py-1 text-right">{x.valid ? `${(x.strength * 100).toFixed(0)}%` : "—"}</td>
              <td className="py-1 text-right text-bull">{x.bullContribution.toFixed(1)}</td>
              <td className="py-1 text-right text-bear">{x.bearContribution.toFixed(1)}</td>
            </tr>
          ))}
          <tr className="border-t border-hairline font-semibold">
            <td className="py-1">Total</td>
            <td />
            <td />
            <td className="py-1 text-right text-bull">{c.bullishScore.toFixed(1)}</td>
            <td className="py-1 text-right text-bear">{c.bearishScore.toFixed(1)}</td>
          </tr>
        </tbody>
      </table>
      <ul className="space-y-1 text-[10px] leading-relaxed text-muted-foreground">
        {c.explanation.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Base weights L1 25% · L2 30% · L3 25% · L4 20% are initial research parameters, not proven optimal.
      </p>
    </div>
  );
}

function CheckList({ title, items }: { title: string; items: { key: string; ok: boolean | null; label: string; detail: string }[] }) {
  return (
    <div>
      <div className="eyebrow mb-1.5">{title}</div>
      <ul className="space-y-1.5">
        {items.map((i) => (
          <li key={i.key} className="flex gap-2 text-[11px]">
            {i.ok === null ? <MinusCircle className="mt-px size-3.5 shrink-0 text-muted-foreground" /> : i.ok ? <CheckCircle2 className="mt-px size-3.5 shrink-0 text-bull" /> : <XCircle className="mt-px size-3.5 shrink-0 text-bear" />}
            <span className="min-w-0">
              <span className="font-medium">{i.label}</span>
              <span className="text-muted-foreground"> — {i.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
