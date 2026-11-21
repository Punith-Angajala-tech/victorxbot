import { FlaskConical, Play, Square } from "lucide-react";
import { useState } from "react";
import { Tag } from "@/components/vx/Badges";
import { Panel } from "@/components/vx/Panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DatasetOption, RunState } from "@/hooks/use-research-lab";
import { DEFAULT_QUANT_CONFIG, type ModelType, type QuantConfig, type WindowMode } from "@/lib/quant/config";
import type { ExperimentInput } from "@/lib/quant/experiment";
import { MODEL_ADAPTERS } from "@/lib/quant/ml/models";
import { STRATEGIES } from "@/lib/quant/strategies";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</span>
      {children}
    </label>
  );
}

export function ResearchControls({ datasets, run, onStart, onCancel }: { datasets: DatasetOption[]; run: RunState; onStart: (d: DatasetOption, input: ExperimentInput) => void; onCancel: () => void }) {
  const [dsKey, setDsKey] = useState(datasets[0]!.key);
  const [model, setModel] = useState<ModelType>("logistic");
  const [horizon, setHorizon] = useState(12);
  const [mode, setMode] = useState<WindowMode>("rolling");
  const [strategyIds, setStrategyIds] = useState(STRATEGIES.map((s) => s.id));
  const ds = datasets.find((d) => d.key === dsKey)!;
  const busy = run.status === "running" || run.status === "loading";
  const config: QuantConfig = { ...DEFAULT_QUANT_CONFIG, label: { ...DEFAULT_QUANT_CONFIG.label, horizon }, embargoBars: horizon, walkForward: { ...DEFAULT_QUANT_CONFIG.walkForward, mode }, ml: { ...DEFAULT_QUANT_CONFIG.ml, model } };
  return (
    <Panel title="New experiment" icon={FlaskConical} action={<Tag tone={ds.provenance === "simulated" ? "warn" : "info"}>{ds.provenance}</Tag>}>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Dataset">
          <Select value={dsKey} onValueChange={setDsKey}>
            <SelectTrigger aria-label="Dataset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {datasets.map((d) => (
                <SelectItem key={d.key} value={d.key}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Model">
          <Select value={model} onValueChange={(v) => setModel(v as ModelType)}>
            <SelectTrigger aria-label="Model">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(MODEL_ADAPTERS).map((m) => (
                <SelectItem key={m.type} value={m.type} disabled={!m.available}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Label horizon (bars)">
          <Select value={String(horizon)} onValueChange={(v) => setHorizon(Number(v))}>
            <SelectTrigger aria-label="Label horizon">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[6, 12, 24].map((h) => (
                <SelectItem key={h} value={String(h)}>
                  {h} bars
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Walk-forward window">
          <Select value={mode} onValueChange={(v) => setMode(v as WindowMode)}>
            <SelectTrigger aria-label="Walk-forward window">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="rolling">Rolling</SelectItem>
              <SelectItem value="expanding">Expanding</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{ds.description}</p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        {STRATEGIES.map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-xs">
            <Checkbox checked={strategyIds.includes(s.id)} onCheckedChange={(c) => setStrategyIds((ids) => (c ? [...ids, s.id] : ids.filter((x) => x !== s.id)))} />
            {s.name}
          </label>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="glow" onClick={() => onStart(ds, { strategyIds: STRATEGIES.map((s) => s.id).filter((id) => strategyIds.includes(id)), config })} disabled={busy || strategyIds.length === 0}>
          <Play />
          Run experiment
        </Button>
        {busy && (
          <Button variant="outline" onClick={onCancel}>
            <Square />
            Cancel
          </Button>
        )}
        <div className="min-w-48 flex-1">
          {run.status !== "idle" && (
            <>
              <div className="flex items-center justify-between text-[11px]">
                <span className={run.status === "failed" ? "text-bear" : "text-muted-foreground"}>{run.status === "failed" ? `Failed: ${run.error}` : `${run.stage}${run.datasetLabel ? ` · ${run.datasetLabel}` : ""}`}</span>
                <span className="num text-muted-foreground">{Math.round(run.progress * 100)}%</span>
              </div>
              <Progress value={run.progress * 100} className="mt-1 h-1.5" />
            </>
          )}
        </div>
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
        Experiments run in the background in this browser. Costs: {DEFAULT_QUANT_CONFIG.costs.spreadBps} bp spread + {DEFAULT_QUANT_CONFIG.costs.slippageBps} bp slippage per side. Split {DEFAULT_QUANT_CONFIG.split.trainFrac * 100}/{DEFAULT_QUANT_CONFIG.split.valFrac * 100}/{DEFAULT_QUANT_CONFIG.split.testFrac * 100} train/validation/test in time order; the test period is evaluated once.
      </p>
    </Panel>
  );
}
