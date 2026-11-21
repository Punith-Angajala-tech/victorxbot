import type { ExperimentRecord } from "./experiment";

/** ResearchReportService — plain-language summary and exports. Numbers are copied from the record, never re-derived. */

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
const bps = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(v * 1e4).toFixed(2)} bps`);
const day = (s: number | null) => (s === null ? "—" : new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC");

export interface ReportSection {
  heading: string;
  lines: string[];
}

export function buildReport(r: ExperimentRecord): ReportSection[] {
  const st = r.statistics;
  const bestStrat = [...r.strategies].sort((a, b) => (b.test.expectancy ?? -1) - (a.test.expectancy ?? -1))[0];
  return [
    {
      heading: "Experiment",
      lines: [
        `ID ${r.id} · quant ${r.versions.quant} · features ${r.versions.features}`,
        `Dataset ${r.dataset.label} (${r.dataset.provenance}, ${r.dataset.bars} × ${r.dataset.timeframe} bars, ${day(r.dataset.first)} → ${day(r.dataset.last)})`,
        `Train ${day(r.periods.times.train[0])} → ${day(r.periods.times.train[1])}; validation ${day(r.periods.times.validation[0])} → ${day(r.periods.times.validation[1])}; test ${day(r.periods.times.test[0])} → ${day(r.periods.times.test[1])}. Purge ${r.periods.horizon}, embargo ${r.periods.embargo} bars.`,
        r.dataset.quality.issues.length ? `Data issues: ${r.dataset.quality.issues.join("; ")}` : "No data-quality issues.",
      ],
    },
    {
      heading: "Statistical findings",
      lines: [
        st.scope,
        `Log returns: n ${st.returns.n}, mean ${bps(st.returns.mean)}, std ${bps(st.returns.std)}, skew ${st.returns.skewness?.toFixed(2)}, excess kurtosis ${st.returns.kurtosis?.toFixed(2)}.`,
        ...st.tests.map((t) => `${t.name}: H₀ "${t.nullHypothesis}" — ${t.interpretation}`),
        st.correlation.note,
      ],
    },
    {
      heading: "Strategies",
      lines: r.strategies.map((s) => `${s.name}: pre-test ${s.preTest.trades} trades, expectancy ${bps(s.preTest.expectancy)} (95% CI ${s.preTest.expectancyCI95 ? `${bps(s.preTest.expectancyCI95[0])} to ${bps(s.preTest.expectancyCI95[1])}` : "—"}); test ${s.test.trades} trades, ${bps(s.test.expectancy)}. ${s.preTest.note}`).concat(bestStrat ? [`Highest test expectancy: ${bestStrat.name} — with ${bestStrat.test.trades} trades this is not evidence of an edge.`] : []),
    },
    {
      heading: "Machine learning",
      lines: r.ml.available
        ? [
            `${r.ml.modelLabel} on ${r.ml.features.length} features; label: ${r.ml.label.description}`,
            `Test: accuracy ${pct(r.ml.test?.accuracy)} vs majority baseline ${pct(r.ml.test?.baselineAccuracy)}, balanced accuracy ${pct(r.ml.test?.balancedAccuracy)}, AUC ${r.ml.test?.auc?.toFixed(3) ?? "—"}, n ${r.ml.test?.n}.`,
            `Walk-forward folds (balanced accuracy): ${r.ml.folds.map((f) => pct(f.metrics.balancedAccuracy)).join(", ")}.`,
            "Model probability is the classifier's output, not a win rate.",
          ]
        : [`Model not trained: ${r.ml.unavailableReason}`],
    },
    {
      heading: "Robustness",
      lines: [
        `PBO ${r.robustness.pbo === null ? "—" : pct(r.robustness.pbo, 0)} over ${r.robustness.pboSplits} CSCV splits of ${r.robustness.variants} strategy variants (lower is better; > 50% indicates overfitting).`,
        ...r.robustness.strategies.map((s) => `${s.strategyId}: ${s.verdict}${s.reasons.length ? ` — ${s.reasons.join("; ")}` : ""}`),
      ],
    },
    { heading: "Ensemble", lines: [r.ensemble.verdict] },
    { heading: "Promotion checks", lines: r.promotion.map((c) => `${c.ok ? "PASS" : "FAIL"} ${c.label}: ${c.detail}`) },
  ];
}

export function reportMarkdown(r: ExperimentRecord): string {
  return [`# VICTOR-X research report — ${r.id}`, "", ...buildReport(r).flatMap((s) => [`## ${s.heading}`, ...s.lines.map((l) => `- ${l}`), ""]), "_Research output only. No result here is a guarantee of future performance._"].join("\n");
}
