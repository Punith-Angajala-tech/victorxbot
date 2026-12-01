import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown, CircleDashed, Loader2, Minimize2, Maximize2, Play, Square, TriangleAlert, XCircle, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import type { ScalperSignal, ScalperStage, ScanResult } from "@/lib/engine/scalper";
import { fmtPrice } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ProvenanceBadge, Tag } from "./Badges";
import { Panel } from "./Panel";

const FAMILY_LABEL: Record<ScalperSignal["family"], string> = {
  TREND_CONTINUATION: "Trend continuation",
  BREAKOUT_RETEST: "Breakout & retest",
  LIQUIDITY_SWEEP: "Liquidity sweep reversal",
  RANGE_ROTATION: "Range rotation",
  MOMENTUM_EXPANSION: "Momentum expansion",
};

function StageIcon({ s }: { s: ScalperStage["status"] }) {
  if (s === "completed") return <CheckCircle2 className="size-3.5 text-bull" />;
  if (s === "failed") return <XCircle className="size-3.5 text-bear" />;
  if (s === "warning") return <TriangleAlert className="size-3.5 text-warning" />;
  return <CircleDashed className="size-3.5 text-muted-foreground" />;
}

function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-hairline bg-muted/20 px-3 py-2 text-[11px]">
      <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
        {title}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-2 space-y-1.5 text-muted-foreground">{children}</div>
    </details>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="num text-right text-foreground">{v}</span>
    </div>
  );
}

function Countdown({ until }: { until: number }) {
  const now = useNow();
  if (now === null) return <span>—</span>;
  const left = Math.max(0, until - now);
  const m = Math.floor(left / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return <span className={cn("num", left === 0 && "text-bear")}>{left === 0 ? "Expired" : `${m}:${String(s).padStart(2, "0")}`}</span>;
}

export function ScalperCard({ s, saveState }: { s: ScalperSignal; saveState: string }) {
  const [min, setMin] = useState(false);
  const buy = s.direction === "BUY";
  const instrumentLabel = s.isProxy ? `${s.dataInstrument} — GOLD-BACKED PROXY` : s.dataInstrument;
  return (
    <motion.div layout initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} className={cn("glass rounded-2xl border p-4", buy ? "border-bull/40" : "border-bear/40")} aria-label={`Scalper ${s.direction} signal`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="eyebrow flex items-center gap-1.5"><Zap className="size-3 text-primary" />VICTOR-X Scalper Mode</div>
          <div className={cn("mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight", buy ? "text-bull" : "text-bear")}>
            {buy ? <ArrowUpRight className="size-6" /> : <ArrowDownRight className="size-6" />}
            {s.direction}
          </div>
          <div className="text-xs text-muted-foreground">{FAMILY_LABEL[s.family]}</div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button type="button" onClick={() => setMin((v) => !v)} aria-label={min ? "Restore card" : "Minimize card"} className="rounded-md p-1 text-muted-foreground hover:text-foreground">
            {min ? <Maximize2 className="size-3.5" /> : <Minimize2 className="size-3.5" />}
          </button>
          <Tag tone="bull">Gate passed</Tag>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Tag tone={s.isProxy ? "warn" : "info"}>{instrumentLabel}</Tag>
        <ProvenanceBadge provenance={s.provenance} />
      </div>
      {!min && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {[
              ["Entry zone", `${fmtPrice(s.entry.zoneLow)} – ${fmtPrice(s.entry.zoneHigh)}`],
              ["Entry ref.", fmtPrice(s.entry.preferred)],
              ["TP1", `${fmtPrice(s.targets.tp1.price)} · ${s.targets.tp1.netRewardRisk.toFixed(2)}R net`],
              ["TP2", `${fmtPrice(s.targets.tp2.price)} · ${s.targets.tp2.netRewardRisk.toFixed(2)}R net`],
              ["SL / invalidation", fmtPrice(s.stop.price)],
              ["Reference", fmtPrice(s.reference)],
              ["Quality score", `${s.quality.score.toFixed(1)} / 100`],
              ["Expires in", <Countdown key="c" until={s.expiresAt} />],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-xl border border-hairline bg-muted/20 px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{k}</div>
                <div className="num mt-0.5 font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Quality score summarises evidence — it is not a win probability. Levels are analytical references{s.isProxy ? " in PAXG/USDT, not spot XAUUSD prices" : ""}. No orders are placed.
          </p>
          <div className="mt-3 space-y-2">
            <Details title="Market context">
              {s.alignment.views.map((v) => <Row key={v.timeframe} k={`${v.timeframe.toUpperCase()} · ${v.role}`} v={v.bias} />)}
            </Details>
            <Details title="Four-layer evidence">
              {s.layers.map((l) => <Row key={l.name} k={l.name} v={l.direction} />)}
            </Details>
            <Details title="Setup details">
              <p className="text-foreground">Supporting</p>
              <ul className="list-disc pl-4">{s.setup.supporting.map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="text-foreground">Conflicting</p>
              <ul className="list-disc pl-4">{s.setup.conflicting.length ? s.setup.conflicting.map((x) => <li key={x}>{x}</li>) : <li>None recorded</li>}</ul>
              <p>Invalidation: {s.setup.invalidationCondition}</p>
            </Details>
            <Details title="Price calculations">
              <p>Entry: {s.entry.derivation}</p>
              <p>SL: {s.stop.structuralSource} · {s.stop.bufferMethod} (ATR {s.stop.atr.toFixed(2)})</p>
              <p>TP1: {s.targets.tp1.basis} · {s.targets.tp1.kind}</p>
              <p>TP2: {s.targets.tp2.basis} · {s.targets.tp2.kind}</p>
              <p>Costs: spread {s.cost.spread?.toFixed(3)} + 2×{s.cost.slippage} slippage assumption. {s.cost.convention}.</p>
            </Details>
            <Details title="Validation">
              {s.quality.checks.map((c) => <Row key={c.id} k={c.label} v={c.pass ? "pass" : "fail"} />)}
              <Row k="Research model" v="not used" />
            </Details>
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-hairline pt-2 text-[10px]">
            <dt className="text-muted-foreground">Signal ID</dt><dd className="num truncate text-right">{s.id}</dd>
            <dt className="text-muted-foreground">Data time</dt><dd className="num text-right">{formatIST(s.dataTimestamp, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST</dd>
            <dt className="text-muted-foreground">Analysis</dt><dd className="num text-right">{(s.analysisDurationMs / 1000).toFixed(2)}s · {s.strategyVersion}</dd>
            <dt className="text-muted-foreground">History</dt><dd className="text-right">{saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : saveState === "failed" ? "Could not save" : "Sign in to save"}</dd>
          </dl>
        </>
      )}
    </motion.div>
  );
}

export function ScalperPanel({ running, stages, result, saveState, error, canRun, blockReason, onGenerate, onCancel }: {
  running: boolean;
  stages: ScalperStage[];
  result: ScanResult | null;
  saveState: string;
  error: string | null;
  canRun: boolean;
  blockReason: string | null;
  onGenerate: () => void;
  onCancel: () => void;
}) {
  const visible = stages.slice(-6);
  return (
    <Panel title="Scalper analysis" icon={Zap} className="h-full">
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <Button variant="glow" size="lg" className="flex-1" onClick={onGenerate} disabled={running || !canRun}>
            {running ? <Loader2 className="animate-spin" /> : <Play />}
            {running ? "Analysing…" : "Generate signal"}
          </Button>
          {running && <Button variant="outline" size="lg" onClick={onCancel} aria-label="Cancel analysis"><Square /></Button>}
        </div>
        <p className="-mt-2 min-h-4 text-[11px] text-muted-foreground">{error ?? blockReason ?? "One action runs the full 1H → 15M → 5M → 1M analysis. A card appears only if a setup passes every check."}</p>

        {(running || (stages.length > 0 && !result?.signal)) && (
          <ul className="space-y-1.5" aria-live="polite">
            <AnimatePresence initial={false}>
              {visible.map((s) => (
                <motion.li key={`${s.id}-${s.scan}-${s.completedAt}`} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-2 text-[11px]">
                  <StageIcon s={s.status} />
                  <div className="min-w-0">
                    <span className="font-medium">{s.label}</span>
                    <span className="block truncate text-muted-foreground" title={s.summary}>{s.summary}</span>
                  </div>
                  <span className="num ml-auto shrink-0 text-muted-foreground">{s.durationMs}ms</span>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        {result?.signal ? (
          <ScalperCard s={result.signal} saveState={saveState} />
        ) : result && !running ? (
          <div className="rounded-2xl border border-dashed border-hairline px-4 py-5 text-center">
            <p className="text-sm font-medium">{result.status === "cancelled" ? "Analysis cancelled" : result.status === "unavailable" ? "Analysis unavailable" : "Scan completed — no validated setup yet"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{result.reason} {result.status !== "cancelled" && "Try again once fresh bars arrive."}</p>
            {result.candidates.length > 0 && (
              <ul className="mt-3 space-y-1 text-left text-[11px] text-muted-foreground">
                {result.candidates.map((c) => <li key={c.setup.candidateId}>• {FAMILY_LABEL[c.setup.family]} {c.setup.side === "bullish" ? "BUY" : "SELL"}: {c.rejectedReason}</li>)}
              </ul>
            )}
            <p className="num mt-2 text-[10px] text-muted-foreground">{result.scans} scan(s) · {(result.durationMs / 1000).toFixed(1)}s</p>
          </div>
        ) : !running ? (
          <div className="rounded-2xl border border-dashed border-hairline px-4 py-8 text-center">
            <Zap className="mx-auto mb-2 size-5 text-muted-foreground" />
            <p className="text-sm font-medium">Ready to scan</p>
            <p className="mt-1 text-xs text-muted-foreground">Evaluates trend continuation, breakout retest, liquidity sweep, range rotation and momentum expansion.</p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
