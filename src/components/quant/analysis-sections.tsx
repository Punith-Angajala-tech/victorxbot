import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useState } from "react";
import { Tag } from "@/components/vx/Badges";
import { Panel } from "@/components/vx/Panel";
import type { ExperimentRecord } from "@/lib/quant/experiment";
import { bps, CHART, ci, DataTable, num, pct, SampleTag, Source, Stat, tooltipStyle, utc } from "./shared";

export function StatisticsSection({ exp }: { exp: ExperimentRecord }) {
  const st = exp.statistics;
  const r = st.returns;
  const hist = st.returnHistogram.counts.map((c, i) => ({ bin: (((st.returnHistogram.edges[i]! + st.returnHistogram.edges[i + 1]!) / 2) * 1e4).toFixed(1), count: c }));
  const acf = st.acf.map((v, i) => ({ lag: i + 1, acf: v, pacf: st.pacf[i] ?? 0 }));
  const vol = st.rollingVolatility.map((p) => ({ t: utc(p.time), v: p.value * 1e4 }));
  const cm = st.correlation;
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{st.scope}</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Stat label="Observations" value={r.n} sub={`${exp.dataset.timeframe} log returns`} />
        <Stat label="Mean / median" value={`${bps(r.mean, 2)} / ${bps(r.median, 2)}`} sub={`95% CI ${ci(r.meanCI95, (v) => bps(v, 2))}`} />
        <Stat label="Std / variance" value={bps(r.std, 2)} sub={`var ${r.variance?.toExponential(2) ?? "—"}`} />
        <Stat label="Skewness" value={num(r.skewness)} />
        <Stat label="Excess kurtosis" value={num(r.kurtosis)} sub="normal = 0" />
        <Stat label="Robust outliers" value={st.outlierCount} sub="|robust z| > 4" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Return distribution (bp)">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={hist}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="bin" tick={{ fontSize: 9, fill: CHART.muted }} interval={5} />
                <YAxis width={32} tick={{ fontSize: 10, fill: CHART.muted }} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [v, "Bars"]} labelFormatter={(l) => `${l} bp`} />
                <Bar dataKey="count" fill={CHART.info} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Source>{exp.dataset.label}, pre-test period.</Source>
        </Panel>
        <Panel title="Autocorrelation (ACF / PACF)">
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart data={acf}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="lag" tick={{ fontSize: 10, fill: CHART.muted }} />
                <YAxis width={36} tick={{ fontSize: 10, fill: CHART.muted }} />
                <Tooltip {...tooltipStyle} formatter={(v: number, n) => [v.toFixed(3), String(n).toUpperCase()]} labelFormatter={(l) => `Lag ${l}`} />
                <ReferenceLine y={st.acfBand} stroke={CHART.warn} strokeDasharray="3 3" />
                <ReferenceLine y={-st.acfBand} stroke={CHART.warn} strokeDasharray="3 3" />
                <Bar dataKey="acf" fill={CHART.info} isAnimationActive={false} />
                <Bar dataKey="pacf" fill={CHART.muted} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Source>Dashed lines: ±1.96/√n approximate 95% band for white noise.</Source>
        </Panel>
      </div>
      <Panel title="Statistical tests">
        <DataTable
          head={["Test", "Null hypothesis", "Statistic", "p-value", "Decision (α 0.05)", "n"]}
          rows={st.tests.map((t) => [
            <span key="n" className="font-medium">{t.name}</span>,
            <span key="h" className="block max-w-72 text-left whitespace-normal">{t.nullHypothesis}</span>,
            num(t.statistic, 3),
            t.pValue === null ? "—" : t.pValue < 0.0001 ? "< 0.0001" : t.pValue.toFixed(4),
            t.rejectNull === null ? <Tag key="d" tone="warn">insufficient</Tag> : <Tag key="d" tone={t.rejectNull ? "info" : "muted"}>{t.rejectNull ? "reject H₀" : "keep H₀"}</Tag>,
            t.n,
          ])}
        />
        <ul className="mt-3 space-y-1 text-[11px] text-muted-foreground">
          {st.tests.map((t) => (
            <li key={t.name}>
              <span className="font-medium text-foreground">{t.name}:</span> {t.interpretation}
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Correlation matrix (Spearman)">
          <div className="overflow-x-auto">
            <table className="text-[10px]">
              <thead>
                <tr>
                  <th />
                  {cm.ids.map((id) => (
                    <th key={id} className="num h-20 px-0.5 align-bottom font-medium text-muted-foreground">
                      <span className="inline-block -rotate-60 origin-bottom-left translate-x-2 whitespace-nowrap">{id}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cm.ids.map((row, i) => (
                  <tr key={row}>
                    <th className="num pr-2 text-right font-medium whitespace-nowrap text-muted-foreground">{row}</th>
                    {cm.ids.map((col, j) => {
                      const v = cm.spearman[i]![j] ?? null;
                      const a = v === null ? 0 : Math.round(Math.abs(v) * 80);
                      return (
                        <td key={col} title={`${row} × ${col}: ρ ${num(v, 3)}, Pearson ${num(cm.pearson[i]![j] ?? null, 3)}, n ${cm.n[i]![j]}`} className="num size-7 text-center" style={{ background: v === null ? undefined : `color-mix(in oklch, ${v >= 0 ? CHART.bull : CHART.bear} ${a}%, transparent)` }}>
                          {v === null ? "" : v.toFixed(1)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Source>{cm.note} Hover a cell for Pearson and sample size.</Source>
        </Panel>
        <div className="space-y-4">
          <Panel title="Conditional probabilities">
            <DataTable head={["Condition → event", "n", "P(event | condition)", "95% CI", "Base rate"]} rows={st.conditional.map((c) => [`${c.condition} → ${c.event}`, <SampleTag key="n" ok={c.sufficientSample} n={c.nCondition} />, pct(c.probability), ci(c.ci95, (v) => pct(v, 0)), pct(c.baseRate)])} />
            <Source>Compare each probability with the base rate; an interval that covers the base rate shows no measurable difference.</Source>
          </Panel>
          <Panel title="Rolling volatility (20-bar std, bp)">
            <div className="h-36">
              <ResponsiveContainer>
                <LineChart data={vol}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="t" hide />
                  <YAxis width={32} tick={{ fontSize: 10, fill: CHART.muted }} />
                  <Tooltip {...tooltipStyle} formatter={(v: number) => [`${v.toFixed(2)} bp`, "Std"]} />
                  <Line dataKey="v" stroke={CHART.warn} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export function PatternsSection({ exp }: { exp: ExperimentRecord }) {
  const [id, setId] = useState(exp.patterns[0]?.id ?? "");
  const sel = exp.patterns.find((p) => p.id === id) ?? exp.patterns[0];
  const dist = sel ? sel.distribution.counts.map((c, i) => ({ bin: (((sel.distribution.edges[i]! + sel.distribution.edges[i + 1]!) / 2) * 1e4).toFixed(0), count: c })) : [];
  return (
    <div className="space-y-4">
      <Panel title={`Detected patterns · ${exp.dataset.timeframe} · outcome over ${exp.periods.horizon} bars`}>
        <DataTable
          head={["Pattern", "Occurrences", "Positive rate", "95% CI", "Base rate", "Mean fwd", "Avg MFE", "Avg MAE", "Main regime"]}
          rows={exp.patterns.map((p) => {
            const main = Object.entries(p.regimes).sort((a, b) => b[1] - a[1])[0];
            return [
              <button key="b" onClick={() => setId(p.id)} className={p.id === sel?.id ? "font-semibold text-primary" : "hover:underline"}>
                {p.name}
              </button>,
              <SampleTag key="n" ok={p.sufficientSample} n={p.occurrences} />,
              p.directional ? pct(p.positiveRate) : "n/a",
              p.directional ? ci(p.positiveCI95, (v) => pct(v, 0)) : "—",
              p.directional ? pct(p.baseRate) : "—",
              bps(p.meanForward),
              pct(p.avgMfe, 2),
              pct(p.avgMae, 2),
              main ? `${main[0].toLowerCase()} (${main[1]})` : "—",
            ];
          })}
        />
        <Source>Counted on the bar a pattern forms (pre-test period). Directional patterns report the signed forward log return; non-directional ones (consolidation, volatility expansion) report its absolute size. Historical frequency is not a forecast.</Source>
      </Panel>
      {sel && (
        <Panel title={`${sel.name} — outcome distribution (bp)`} action={<Tag tone="muted">{sel.category}</Tag>}>
          <p className="mb-2 text-xs text-muted-foreground">Formation: {sel.formation}. Period {sel.period ? `${utc(sel.period[0])} → ${utc(sel.period[1])} UTC` : "—"}.</p>
          <div className="h-44">
            <ResponsiveContainer>
              <BarChart data={dist}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="bin" tick={{ fontSize: 9, fill: CHART.muted }} />
                <YAxis width={28} allowDecimals={false} tick={{ fontSize: 10, fill: CHART.muted }} />
                <Tooltip {...tooltipStyle} formatter={(v: number) => [v, "Occurrences"]} labelFormatter={(l) => `${l} bp`} />
                <Bar dataKey="count" fill={CHART.primary} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
    </div>
  );
}
