import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useState } from "react";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { Panel } from "@/components/vx/Panel";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { RunState } from "@/hooks/use-research-lab";
import type { PerformanceMetrics } from "@/lib/quant/backtest";
import type { ExperimentRecord } from "@/lib/quant/experiment";
import type { RegistryState } from "@/lib/quant/registry";
import { buildReport, reportMarkdown } from "@/lib/quant/report";
import { bps, CHART, ci, DataTable, Empty, num, pct, SampleTag, Source, Stat, tooltipStyle, utc } from "./shared";

export function OverviewSection({ experiments, registry, run, selected, onSelect, onRemove }: { experiments: ExperimentRecord[]; registry: RegistryState; run: RunState; selected: ExperimentRecord | null; onSelect: (id: string) => void; onRemove: (id: string) => void }) {
  const models = experiments.filter((e) => e.ml.available).length;
  const validated = registry.entries.filter((e) => e.status === "validated").length;
  const rejected = registry.entries.filter((e) => e.status === "rejected").length;
  const active = registry.entries.find((e) => e.modelId === registry.activeId);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Stat label="Stored experiments" value={experiments.length} sub="this browser" />
        <Stat label="Models evaluated" value={models} sub="trained & tested" />
        <Stat label="Validated models" value={validated} tone={validated ? "bull" : undefined} sub={`${registry.entries.length} registered`} />
        <Stat label="Rejected models" value={rejected} sub="failed checks" />
        <Stat label="Research status" value={run.status === "running" || run.status === "loading" ? "Running" : "Idle"} sub={active ? `Active: ${active.label} v${active.version}` : "No active model"} />
      </div>
      <Panel title="Experiments">
        {experiments.length === 0 ? (
          <Empty>No experiments yet. Choose a dataset above and run one — counts here only reflect experiments you have actually run.</Empty>
        ) : (
          <DataTable
            head={["Experiment", "Dataset", "Bars", "Model test bal. acc.", "Best strategy (test exp.)", "Run", ""]}
            rows={experiments.map((e) => {
              const best = [...e.strategies].sort((a, b) => (b.test.expectancy ?? -1) - (a.test.expectancy ?? -1))[0];
              return [
                <button key="id" className={selected?.id === e.id ? "font-semibold text-primary" : "underline-offset-2 hover:underline"} onClick={() => onSelect(e.id)}>
                  {e.id}
                </button>,
                <span key="ds" className="inline-flex items-center gap-1.5">
                  <ProvenanceBadge provenance={e.dataset.provenance} />
                  {e.dataset.timeframe}
                </span>,
                e.dataset.bars,
                e.ml.available ? pct(e.ml.test?.balancedAccuracy) : "—",
                best ? `${best.name.split(" ")[0]} ${bps(best.test.expectancy)}` : "—",
                new Date(e.createdAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }),
                <Button key="rm" variant="ghost" size="sm" onClick={() => onRemove(e.id)}>
                  Delete
                </Button>,
              ];
            })}
          />
        )}
      </Panel>
    </div>
  );
}

function metricRows(label: string, m: PerformanceMetrics) {
  return [label, <SampleTag key="n" ok={m.sufficientSample} n={m.trades} />, pct(m.winRate), ci(m.winRateCI95, (v) => pct(v, 0)), bps(m.expectancy), ci(m.expectancyCI95, (v) => bps(v)), num(m.profitFactor), num(m.sharpePerTrade), pct(m.maxDrawdown, 2)];
}

export function StrategyLab({ exp }: { exp: ExperimentRecord }) {
  const [id, setId] = useState(exp.strategies[0]?.id ?? "");
  const s = exp.strategies.find((x) => x.id === id) ?? exp.strategies[0];
  const rob = exp.robustness.strategies.find((x) => x.strategyId === s?.id);
  if (!s) return <Empty>No strategies in this experiment.</Empty>;
  const d = s.definition;
  return (
    <div className="space-y-4">
      <Select value={s.id} onValueChange={setId}>
        <SelectTrigger className="w-full md:w-80" aria-label="Strategy">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {exp.strategies.map((x) => (
            <SelectItem key={x.id} value={x.id}>
              {x.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Research hypothesis" action={<Tag tone="muted">{d.family}</Tag>}>
          <p className="text-sm">{d.hypothesis}</p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11px]">
            <dt className="text-muted-foreground">Entry</dt>
            <dd>{d.entry}</dd>
            <dt className="text-muted-foreground">Exit</dt>
            <dd>{d.exit} (target {d.exits.targetAtr}×ATR, max {d.exits.maxHold} bars)</dd>
            <dt className="text-muted-foreground">Invalidation</dt>
            <dd>{d.invalidation} (stop {d.exits.stopAtr}×ATR)</dd>
            <dt className="text-muted-foreground">Features</dt>
            <dd className="num">{d.requiredFeatures.join(", ")}</dd>
            <dt className="text-muted-foreground">Parameters</dt>
            <dd className="num">{Object.entries(d.params).map(([k, v]) => `${k} ${v}`).join(" · ")}</dd>
            <dt className="text-muted-foreground">Regimes</dt>
            <dd>{d.regimes === "any" ? "Any" : d.regimes.join(", ").toLowerCase()}</dd>
            <dt className="text-muted-foreground">Timeframes</dt>
            <dd>{d.timeframes.join(", ")}</dd>
            <dt className="text-muted-foreground">Data</dt>
            <dd>{d.requiredData}</dd>
            <dt className="text-muted-foreground">Limitations</dt>
            <dd>{d.limitations.join("; ")}</dd>
          </dl>
        </Panel>
        <Panel title="Robustness" action={rob && <Tag tone={rob.verdict === "stable" ? "bull" : "warn"}>{rob.verdict}</Tag>}>
          {rob && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Stat label="Deflated Sharpe" value={num(rob.deflatedSharpe)} sub={`${rob.trials} trials, SR₀ ${num(rob.sr0, 3)}`} />
                <Stat label="Sharpe / trade" value={num(rob.sharpePerTrade, 3)} sub="not annualised" />
                <Stat label="Out-of-sample drop" value={rob.degradation === null ? "—" : pct(rob.degradation, 0)} sub="last 30% vs first 70%" />
                <Stat label="MC max DD p50" value={pct(rob.monteCarloMaxDD.p50, 2)} sub="trade-order shuffles" />
                <Stat label="MC max DD p95" value={pct(rob.monteCarloMaxDD.p95, 2)} />
                <Stat label="Sign flips" value={`${rob.signFlips}/${rob.perturbations.length}`} sub={`±${exp.config.robustness.perturbation * 100}% params`} tone={rob.fragile ? "bear" : undefined} />
              </div>
              {rob.reasons.length > 0 && (
                <ul className="space-y-1 text-[11px] text-muted-foreground">
                  {rob.reasons.map((r) => (
                    <li key={r}>• {r}</li>
                  ))}
                </ul>
              )}
              <DataTable head={["Perturbed parameter", "Value", "Trades", "Expectancy"]} rows={rob.perturbations.map((p) => [p.param, num(p.value, 3), p.trades, bps(p.expectancy)])} />
            </div>
          )}
        </Panel>
      </div>
      <Panel title="Historical evaluation">
        <DataTable head={["Period", "Trades", "Win rate", "Win 95% CI", "Expectancy", "Exp. 95% CI", "Profit factor", "Sharpe/trade", "Max DD"]} rows={[metricRows("Pre-test (train + validation)", s.preTest), metricRows("Untouched test", s.test)]} />
        <Source>Returns are per trade, net of costs, position-independent. A high win rate alone does not establish quality — read expectancy with its interval and sample size.</Source>
      </Panel>
      <Panel title="Regime-conditioned profile">
        <DataTable
          head={["Regime", "Bars", "Trades", "Expectancy", "Exp. 95% CI", "Model accuracy", "Model FPR"]}
          rows={exp.regimes.map((r) => {
            const m = r.strategies.find((x) => x.strategyId === s.id)?.metrics;
            return [r.regime.toLowerCase(), `${r.bars} (${pct(r.share, 0)})`, m ? <SampleTag key="n" ok={m.sufficientSample} n={m.trades} /> : 0, bps(m?.expectancy), ci(m?.expectancyCI95, (v) => bps(v)), r.model ? `${pct(r.model.accuracy)}${r.model.sufficient ? "" : " (small)"}` : "—", pct(r.model?.falsePositiveRate)];
          })}
        />
        {exp.regimes.some((r) => r.suggestion) ? (
          <ul className="mt-2 space-y-1 text-[11px] text-muted-foreground">
            {exp.regimes.filter((r) => r.suggestion).map((r) => (
              <li key={r.regime}>• {r.suggestion!.text}</li>
            ))}
          </ul>
        ) : (
          <Source>No regime shows a strategy with a positive expectancy interval and enough trades — no regime-specific configuration is suggested. Suggestions never change production thresholds.</Source>
        )}
      </Panel>
    </div>
  );
}

export function PerformanceSection({ exp }: { exp: ExperimentRecord }) {
  const [id, setId] = useState(exp.strategies[0]?.id ?? "");
  const s = exp.strategies.find((x) => x.id === id) ?? exp.strategies[0];
  if (!s) return <Empty>No strategies in this experiment.</Empty>;
  const m = s.preTest;
  const curve = s.curve.map((p) => ({ t: utc(p.time), equity: p.equity * 1e4, dd: p.drawdown * 1e4 }));
  const dist = m.distribution.counts.map((c, i) => ({ bin: (((m.distribution.edges[i]! + m.distribution.edges[i + 1]!) / 2) * 1e4).toFixed(1), count: c }));
  return (
    <div className="space-y-4">
      <Select value={s.id} onValueChange={setId}>
        <SelectTrigger className="w-full md:w-80" aria-label="Strategy">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {exp.strategies.map((x) => (
            <SelectItem key={x.id} value={x.id}>
              {x.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Stat label="Trades (pre-test)" value={m.trades} sub={m.sufficientSample ? "adequate sample" : "small sample"} tone={m.sufficientSample ? undefined : "warn"} />
        <Stat label="Total return" value={pct(m.totalReturn, 2)} sub={`compounded ${pct(m.compoundedReturn, 2)}`} />
        <Stat label="Avg / median" value={`${bps(m.averageReturn)} / ${bps(m.medianReturn)}`} />
        <Stat label="Win / loss rate" value={`${pct(m.winRate, 0)} / ${pct(m.lossRate, 0)}`} sub={ci(m.winRateCI95, (v) => pct(v, 0))} />
        <Stat label="Sharpe / Sortino" value={`${num(m.sharpePerTrade)} / ${num(m.sortinoPerTrade)}`} sub="per trade" />
        <Stat label="Max / avg DD" value={`${pct(m.maxDrawdown, 2)} / ${pct(m.averageDrawdown, 2)}`} />
        <Stat label="Expectancy" value={bps(m.expectancy)} sub={ci(m.expectancyCI95, (v) => bps(v))} />
        <Stat label="Profit factor" value={num(m.profitFactor)} />
        <Stat label="Avg MFE / MAE" value={`${pct(m.avgMfe, 2)} / ${pct(m.avgMae, 2)}`} />
        <Stat label="Max consecutive" value={`${m.maxConsecutiveWins}W / ${m.maxConsecutiveLosses}L`} />
        <Stat label="Test trades" value={s.test.trades} sub={`exp. ${bps(s.test.expectancy)}`} />
        <Stat label="Dataset" value={exp.dataset.timeframe} sub={exp.dataset.provenance} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Equity curve (cumulative bp, pre-test → test)">
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={curve}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="t" hide />
                <YAxis width={40} tick={{ fontSize: 10, fill: CHART.muted }} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v.toFixed(1)} bp`, "Cumulative"]} />
                <Area dataKey="equity" stroke={CHART.info} fill={CHART.info} fillOpacity={0.15} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <Source>Sum of per-trade net returns in basis points (position-independent). Source: {exp.dataset.label}.</Source>
        </Panel>
        <Panel title="Drawdown curve (bp)">
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={curve}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="t" hide />
                <YAxis width={40} tick={{ fontSize: 10, fill: CHART.muted }} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v.toFixed(1)} bp`, "Drawdown"]} />
                <Area dataKey="dd" stroke={CHART.bear} fill={CHART.bear} fillOpacity={0.15} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Trade return distribution (bp, pre-test)">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={dist}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="bin" tick={{ fontSize: 9, fill: CHART.muted }} interval={3} />
                <YAxis width={28} tick={{ fontSize: 10, fill: CHART.muted }} allowDecimals={false} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [v, "Trades"]} labelFormatter={(l) => `${l} bp`} />
                <Bar dataKey="count" fill={CHART.primary} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Performance breakdown (pre-test)">
          <DataTable head={["Group", "Trades", "Win rate", "Expectancy", "95% CI"]} rows={[...s.bySession.map((b) => ({ ...b, key: `Session · ${b.key}` })), ...s.byRegime.map((b) => ({ ...b, key: `Regime · ${b.key.toLowerCase()}` })), ...s.byPeriod.map((b) => ({ ...b, key: `Period · ${b.key}` }))].map((b) => [b.key, <SampleTag key="n" ok={b.metrics.sufficientSample} n={b.metrics.trades} />, pct(b.metrics.winRate, 0), bps(b.metrics.expectancy), ci(b.metrics.expectancyCI95, (v) => bps(v))])} />
        </Panel>
      </div>
    </div>
  );
}

export function ReportsSection({ exp }: { exp: ExperimentRecord }) {
  const download = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => download(`${exp.id}.md`, reportMarkdown(exp), "text/markdown")}>
          Export report (Markdown)
        </Button>
        <Button variant="outline" onClick={() => download(`${exp.id}.json`, JSON.stringify(exp, null, 2), "application/json")}>
          Export full results (JSON)
        </Button>
      </div>
      {buildReport(exp).map((s) => (
        <Panel key={s.heading} title={s.heading}>
          <ul className="space-y-1.5 text-xs leading-relaxed">
            {s.lines.map((l, i) => (
              <li key={i} className={l.startsWith("FAIL") ? "text-bear" : l.startsWith("PASS") ? "text-bull" : undefined}>
                {l}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
