import { CheckCircle2, MinusCircle, XCircle } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Tag } from "@/components/vx/Badges";
import { Panel } from "@/components/vx/Panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { ExperimentRecord } from "@/lib/quant/experiment";
import type { ClassificationMetrics } from "@/lib/quant/ml/metrics";
import type { PromotionCheck, RegistryEntry, RegistryState } from "@/lib/quant/registry";
import { cn } from "@/lib/utils";
import { CHART, ci, DataTable, Empty, num, pct, SampleTag, Source, Stat, tooltipStyle, utc } from "./shared";

const mRow = (label: string, m: ClassificationMetrics | null) => [label, m?.n ?? "—", pct(m?.accuracy), pct(m?.baselineAccuracy), pct(m?.balancedAccuracy), num(m?.auc, 3), num(m?.logLoss, 3), num(m?.brier, 3), pct(m?.precision), pct(m?.recall)];

export function MLSection({ exp }: { exp: ExperimentRecord }) {
  const ml = exp.ml;
  const ex = exp.explanation;
  const imp = (ex?.importances ?? []).slice(0, 12).map((i) => ({ f: i.feature, perm: i.permutation ?? 0 }));
  const cal = (ml.test?.calibration ?? []).filter((c) => c.n > 0).map((c) => ({ bin: c.bin, predicted: c.predicted, observed: c.observed, n: c.n }));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Stat label="Model" value={ml.modelLabel} sub={`${ml.modelId}`} />
        <Stat label="Training status" value={ml.available ? "Trained" : "Not trained"} sub={ml.unavailableReason ?? `reproducible: ${ml.reproducible ? "yes" : "no"}`} tone={ml.available ? undefined : "warn"} />
        <Stat label="Features" value={ml.features.length} sub={`schema ${ml.featureSchemaHash}`} />
        <Stat label="Samples" value={`${ml.samples.train} / ${ml.samples.validation} / ${ml.samples.test}`} sub="train / val / test" />
        <Stat label="Excluded rows" value={`${ml.samples.neutralExcluded} neutral`} sub={`${ml.samples.missingExcluded} missing features`} />
        <Stat label="Test evaluations" value={ml.testEvaluations} sub="test set used once" />
      </div>
      <Panel title="Label & features">
        <p className="text-xs">{ml.label.description}</p>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Inputs ({ml.features.length}): <span className="num">{ml.features.join(", ")}</span>
        </p>
        {exp.features.redundant.length > 0 && <p className="mt-1 text-[11px] text-muted-foreground">Redundant (|r| ≥ 0.95 on training rows, second member dropped): {exp.features.redundant.map((r) => `${r.a}~${r.b} (${r.r.toFixed(2)})`).join(", ")}</p>}
        {exp.features.unavailable.length > 0 && <p className="mt-1 text-[11px] text-warning">Not generated: {exp.features.unavailable.map((u) => u.id).join(", ")} — {exp.features.unavailable[0]!.reason}</p>}
        <p className="mt-1 text-[11px] text-muted-foreground">Causality check: {exp.features.causality.ok ? `features recomputed on the pre-test prefix matched all ${exp.features.causality.checkedRows} rows` : `mismatch ${exp.features.causality.mismatches.join(", ")}`}.</p>
      </Panel>
      {ml.available ? (
        <>
          <Panel title="Evaluation metrics">
            <DataTable head={["Set", "n", "Accuracy", "Majority baseline", "Balanced acc.", "AUC", "Log loss", "Brier", "Precision", "Recall"]} rows={[mRow("Train", ml.train), mRow("Validation", ml.validation), mRow("Untouched test", ml.test)]} />
            <DataTable className="mt-3" head={["Hyperparameters tried (validation)", "Log loss", "Balanced acc."]} rows={ml.grid.map((g) => [<span key="p" className={cn("num", JSON.stringify(g.params) === JSON.stringify(ml.hyperparameters) && "font-semibold text-primary")}>{Object.entries(g.params).map(([k, v]) => `${k}=${v}`).join(" ")}</span>, num(g.validation.logLoss, 3), pct(g.validation.balancedAccuracy)])} />
            <Source>Chosen by validation log loss from a small fixed grid. Model probability is the classifier's output P(up) — not a win rate and not the four-layer analytical score.</Source>
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Permutation importance (test AUC drop)">
              <div className="h-72">
                <ResponsiveContainer>
                  <BarChart data={imp} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid stroke={CHART.grid} horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 10, fill: CHART.muted }} />
                    <YAxis type="category" dataKey="f" width={100} tick={{ fontSize: 10, fill: CHART.muted }} />
                    <Tooltip {...tooltipStyle} formatter={(v: number) => [v.toFixed(4), "AUC drop"]} />
                    <ReferenceLine x={0} stroke={CHART.muted} />
                    <Bar dataKey="perm" fill={CHART.info} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <Source>{ex?.method.join(". ")}. {ex?.shapNote}</Source>
            </Panel>
            <Panel title="Calibration (test)">
              <div className="h-56">
                <ResponsiveContainer>
                  <LineChart data={cal}>
                    <CartesianGrid stroke={CHART.grid} />
                    <XAxis dataKey="predicted" type="number" domain={[0, 1]} tick={{ fontSize: 10, fill: CHART.muted }} tickFormatter={(v: number) => v.toFixed(1)} />
                    <YAxis domain={[0, 1]} width={32} tick={{ fontSize: 10, fill: CHART.muted }} />
                    <Tooltip {...tooltipStyle} formatter={(v: number, n) => [v.toFixed(3), n === "observed" ? "Observed up rate" : String(n)]} labelFormatter={(l) => `Mean predicted ${Number(l).toFixed(2)}`} />
                    <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke={CHART.muted} strokeDasharray="3 3" />
                    <Line dataKey="observed" stroke={CHART.warn} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <Source>Points close to the dashed diagonal mean probabilities are calibrated. Bins: {cal.map((c) => `${c.bin} n=${c.n}`).join(", ")}.</Source>
              {ml.test && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Confusion (test): TP {ml.test.confusion.tp} · FP {ml.test.confusion.fp} · TN {ml.test.confusion.tn} · FN {ml.test.confusion.fn}
                </p>
              )}
            </Panel>
          </div>
          {ex && (
            <Panel title="Measurements are not interchangeable">
              <dl className="grid gap-2 text-[11px] md:grid-cols-2">
                {ex.distinctions.map((d) => (
                  <div key={d.term} className="rounded-xl bg-muted/40 p-2.5">
                    <dt className="font-semibold">{d.term}</dt>
                    <dd className="mt-0.5 text-muted-foreground">{d.meaning}</dd>
                  </div>
                ))}
              </dl>
              <Source>{ex.limitations.join(" ")}</Source>
            </Panel>
          )}
        </>
      ) : (
        <Empty>{ml.unavailableReason ?? "Model not trained."}</Empty>
      )}
    </div>
  );
}

export function WalkForwardSection({ exp }: { exp: ExperimentRecord }) {
  const n = exp.dataset.bars;
  const P = exp.periods.indices;
  const seg = (r: [number, number], cls: string, label: string) => <div key={label} title={`${label}: bars ${r[0]}–${r[1]}`} className={cn("absolute inset-y-0 rounded", cls)} style={{ left: `${(r[0] / n) * 100}%`, width: `${Math.max(0.5, ((r[1] - r[0]) / n) * 100)}%` }} />;
  const [sid, setSid] = useState(exp.strategies[0]?.id ?? "");
  const s = exp.strategies.find((x) => x.id === sid) ?? exp.strategies[0];
  return (
    <div className="space-y-4">
      <Panel title="Chronological windows">
        <div className="space-y-2">
          <div className="text-[10px] text-muted-foreground uppercase">Final split</div>
          <div className="relative h-5 rounded bg-background/60">
            {seg(P.train, "bg-info/60", "Train")}
            {seg(P.validation, "bg-warning/60", "Validation")}
            {seg(P.test, "bg-bull/60", "Test")}
          </div>
          <div className="text-[10px] text-muted-foreground uppercase">Walk-forward folds ({exp.config.walkForward.mode}) inside the pre-test period</div>
          {exp.ml.folds.map((f) => (
            <div key={f.index} className="relative h-3.5 rounded bg-background/60">
              {seg(f.train, "bg-info/50", `Fold ${f.index + 1} train`)}
              {seg(f.validation, "bg-warning/60", `Fold ${f.index + 1} validation`)}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-info/60" />Train {utc(exp.periods.times.train[0])} → {utc(exp.periods.times.train[1])}</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-warning/60" />Validation {utc(exp.periods.times.validation[0])} → {utc(exp.periods.times.validation[1])}</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-bull/60" />Test {utc(exp.periods.times.test[0])} → {utc(exp.periods.times.test[1])}</span>
        </div>
        <Source>Gaps between windows are the purge ({exp.periods.horizon} bars — label horizon) and embargo ({exp.periods.embargo} bars). Rows are never shuffled; the test window is not used for any choice.</Source>
      </Panel>
      <Panel title="Model fold results">
        <DataTable head={["Fold", "Train bars", "Validation bars", "Train n", "Val n", "Balanced acc.", "AUC", "Log loss"]} rows={exp.ml.folds.map((f) => [f.index + 1, `${f.train[0]}–${f.train[1]}`, `${f.validation[0]}–${f.validation[1]}`, f.trainSamples, f.validationSamples, pct(f.metrics.balancedAccuracy), num(f.metrics.auc, 3), num(f.metrics.logLoss, 3)])} />
        <Source>Fold balanced-accuracy std {num(exp.robustness.model.foldBalancedAccuracyStd, 3)}; validation → test drop {num(exp.robustness.model.validationToTestDrop, 3)}. Drift (PSI train vs test, top features): {exp.robustness.model.drift.map((d) => `${d.feature} ${num(d.psi, 3)}`).join(", ") || "—"} (&gt; 0.25 = large shift).</Source>
      </Panel>
      {s && (
        <Panel title={`Strategy fold results · ${s.name}`}>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {exp.strategies.map((x) => (
              <Button key={x.id} size="sm" variant={x.id === s.id ? "secondary" : "ghost"} onClick={() => setSid(x.id)}>
                {x.name}
              </Button>
            ))}
          </div>
          <DataTable head={["Fold", "Bars", "Trades", "Win rate", "Expectancy", "95% CI"]} rows={s.folds.map((f) => [f.index + 1, `${f.range[0]}–${f.range[1]}`, <SampleTag key="n" ok={f.metrics.sufficientSample} n={f.metrics.trades} />, pct(f.metrics.winRate, 0), `${((f.metrics.expectancy ?? 0) * 1e4).toFixed(1)} bp`, ci(f.metrics.expectancyCI95, (v) => `${(v * 1e4).toFixed(1)}`)])} />
          <Source>Rule-based strategies have fixed parameters (no fitting), so each fold is an independent historical evaluation window.</Source>
        </Panel>
      )}
    </div>
  );
}

function CheckIcon({ ok }: { ok: boolean | null }) {
  if (ok === null) return <MinusCircle className="mt-px size-3.5 shrink-0 text-muted-foreground" />;
  return ok ? <CheckCircle2 className="mt-px size-3.5 shrink-0 text-bull" /> : <XCircle className="mt-px size-3.5 shrink-0 text-bear" />;
}

function Checks({ checks }: { checks: PromotionCheck[] }) {
  return (
    <ul className="space-y-1.5">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-2 text-[11px]">
          <CheckIcon ok={c.ok} />
          <span>
            <span className="font-medium">{c.label}</span>
            <span className="text-muted-foreground"> — {c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const STATUS_TONE: Record<RegistryEntry["status"], "bull" | "bear" | "muted" | "info"> = { candidate: "info", validated: "bull", rejected: "bear", archived: "muted" };

export function RegistrySection({ exp, registry, actions }: { exp: ExperimentRecord | null; registry: RegistryState; actions: { register: (e: ExperimentRecord) => void; decide: (id: string, by: string, ok: boolean) => void; activate: (id: string) => void; rollback: () => void; archive: (id: string) => void } }) {
  const [approver, setApprover] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const registered = exp?.candidate ? registry.entries.some((e) => e.modelId === exp.candidate!.modelId && e.experimentId === exp.id) : false;
  const safe = (f: () => void) => {
    try {
      setError(null);
      f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    }
  };
  return (
    <div className="space-y-4">
      {exp && (
        <Panel title="Model comparison · same untouched test period">
          <DataTable
            head={["Component", "Status", "Directional calls", "Coverage", "Hit rate", "95% CI", "Stability (sd)"]}
            rows={exp.ensemble.components.map((c) => [c.label, c.available ? <Tag key="a" tone="bull">available</Tag> : <span key="a" className="text-muted-foreground" title={c.reason ?? ""}>unavailable</span>, c.calls, pct(c.coverage, 0), pct(c.hitRate), ci(c.hitCI95, (v) => pct(v, 0)), num(c.stability, 3)])}
          />
          <p className="mt-2 text-xs">{exp.ensemble.verdict}</p>
          <Source>
            Hit rate = share of non-zero calls whose sign matched the {exp.ensemble.horizon}-bar forward move. Weights: {Object.entries(exp.ensemble.weights).map(([k, v]) => `${k} ${v}`).join(", ")}; ensemble calls when |weighted score| ≥ {exp.ensemble.threshold}. Disagreement frequency {pct(exp.ensemble.disagreementFrequency, 0)}.
            {exp.ensemble.latest && ` Latest bar breakdown: ${exp.ensemble.latest.contributions.map((c) => `${c.id} ${c.call === null ? "n/a" : c.contribution.toFixed(2)}`).join(", ")} → score ${num(exp.ensemble.latest.score)}.`}
          </Source>
        </Panel>
      )}
      {exp?.candidate && (
        <Panel title="Candidate from this experiment" action={<Button size="sm" variant="outline" disabled={registered} onClick={() => actions.register(exp)}>{registered ? "Registered" : "Register as candidate"}</Button>}>
          <Checks checks={exp.promotion} />
        </Panel>
      )}
      <Panel title="Model registry" action={<Button size="sm" variant="outline" onClick={() => safe(actions.rollback)} disabled={!registry.activeId && registry.activeHistory.length === 0}>Roll back</Button>}>
        {error && <p className="mb-2 text-xs text-bear">{error}</p>}
        {registry.entries.length === 0 ? (
          <Empty>No models registered. Register a candidate from an experiment; only validated models can ever reach the signal engine.</Empty>
        ) : (
          <div className="space-y-3">
            {[...registry.entries].reverse().map((e) => (
              <div key={e.modelId + e.experimentId} className="rounded-2xl border border-hairline bg-muted/30 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{e.label} v{e.version}</span>
                  <Tag tone={STATUS_TONE[e.status]}>{e.status}</Tag>
                  {registry.activeId === e.modelId && <Tag tone="bull" dot>active</Tag>}
                  <span className="num ml-auto text-[10px] text-muted-foreground">{e.modelId} · {e.timeframe} · checksum {e.checksum}</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                  <Stat label="Test balanced acc." value={pct(e.metrics.test?.balancedAccuracy)} sub={`n ${e.metrics.test?.n ?? 0}`} />
                  <Stat label="Test AUC" value={num(e.metrics.test?.auc, 3)} />
                  <Stat label="Trained" value={new Date(e.trainedAt).toLocaleDateString("en-GB")} sub={e.datasetProvenance} />
                  <Stat label="Approval" value={e.approval ? e.approval.by : "—"} />
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11px] text-muted-foreground">Promotion checks</summary>
                  <div className="mt-2">
                    <Checks checks={e.checks} />
                  </div>
                </details>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {e.status === "candidate" &&
                    (confirm === e.modelId ? (
                      <>
                        <Input value={approver} onChange={(ev) => setApprover(ev.target.value)} placeholder="Approver name" className="h-8 w-44" aria-label="Approver name" />
                        <label className="flex items-center gap-1.5 text-[11px]">
                          <Checkbox id={`ok-${e.modelId}`} onCheckedChange={(c) => c && approver.trim() && (safe(() => actions.decide(e.modelId, approver.trim(), true)), setConfirm(null))} disabled={!approver.trim()} />I independently reviewed these results
                        </label>
                        <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setConfirm(e.modelId)}>
                        Review & decide
                      </Button>
                    ))}
                  {e.status === "validated" && registry.activeId !== e.modelId && (
                    <Button size="sm" variant="outline" onClick={() => safe(() => actions.activate(e.modelId))}>
                      Activate as research evidence
                    </Button>
                  )}
                  {e.status !== "archived" && (
                    <Button size="sm" variant="ghost" onClick={() => safe(() => actions.archive(e.modelId))}>
                      Archive
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <Source>A model is validated only if every check passes and a reviewer approves it; any failed check rejects it. Approval is recorded on this device only — there is no sign-in protecting it yet. Activated models add supplementary evidence to the signal card and never change four-layer thresholds or decisions.</Source>
      </Panel>
      <Panel title="Promotion & rollback history">
        {registry.audit.length === 0 ? (
          <Empty>No registry activity yet.</Empty>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto text-[11px]">
            {[...registry.audit].reverse().map((a, i) => (
              <li key={i} className="flex gap-2">
                <span className="num shrink-0 text-muted-foreground">{new Date(a.at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "medium" })}</span>
                <span className="font-medium">{a.action}</span>
                <span className="truncate text-muted-foreground">{a.note}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
