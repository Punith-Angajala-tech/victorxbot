import { useEffect, useMemo, useState } from "react";
import { Activity, Download, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AppShell } from "@/components/vx/AppShell";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { Panel } from "@/components/vx/Panel";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed, type FeedSource } from "@/hooks/use-market-feed";
import { useNow } from "@/hooks/use-now";
import { useResearchEvidence } from "@/hooks/use-research-evidence";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { useValidationHistory } from "@/hooks/use-validation";
import { buildEngineInput } from "@/lib/engine/input";
import { DEFAULT_CONFIG } from "@/lib/engine/config";
import { generateSignal } from "@/lib/engine/SignalGenerationOrchestrator";
import { createValidationReport } from "@/lib/validation/run";
import type { CheckStatus, NumericalComparison, SignalQualityStatus, ValidationReport, ValidationStatus } from "@/lib/validation/types";

const VALIDATION_STATUSES: ValidationStatus[] = ["VALIDATED", "CONDITIONALLY_VALIDATED", "INSUFFICIENT_EVIDENCE", "REJECTED", "VALIDATION_ERROR"];

function toneForStatus(status: ValidationStatus | SignalQualityStatus | CheckStatus): "bull" | "warn" | "bear" | "muted" {
  if (status === "VALIDATED" || status === "APPROVED_FOR_ANALYTICAL_DISPLAY" || status === "PASS") return "bull";
  if (status === "REJECTED" || status === "VALIDATION_ERROR" || status === "FAIL") return "bear";
  if (status === "UNAVAILABLE") return "muted";
  return "warn";
}

function numberText(value: number | null, digits = 6): string {
  return value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);
}

function dateText(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(date) + " IST";
}

function Count({ label, value, note, status }: { label: string; value: number; note: string; status?: ValidationStatus }) {
  return (
    <div className="min-w-0 border-l border-border pl-4 first:border-0 first:pl-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="num mt-1 text-2xl font-semibold">{value}</div>
      <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
        {status && <Tag tone={toneForStatus(status)}>{status.replaceAll("_", " ")}</Tag>}
        <span>{note}</span>
      </div>
    </div>
  );
}

function CheckLine({ check }: { check: ValidationReport["checks"][number] }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{check.label}</div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{check.detail}</p>
      </div>
      <Tag tone={toneForStatus(check.status)}>{check.status}</Tag>
    </div>
  );
}

function ComparisonTable({ rows }: { rows: NumericalComparison[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-border text-[10px] text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Calculation</th>
            <th className="py-2 pr-3 font-medium">Frame</th>
            <th className="py-2 pr-3 font-medium">Primary</th>
            <th className="py-2 pr-3 font-medium">Reference</th>
            <th className="py-2 pr-3 font-medium">Absolute error</th>
            <th className="py-2 pr-3 font-medium">Relative error</th>
            <th className="py-2 pr-3 font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/70 align-top last:border-0">
              <td className="py-2.5 pr-3">
                <div className="font-medium">{row.label}</div>
                <div className="mt-1 max-w-sm text-[10px] text-muted-foreground">{row.convention}</div>
              </td>
              <td className="num py-2.5 pr-3">{row.timeframe}</td>
              <td className="num py-2.5 pr-3">{numberText(row.primary)}</td>
              <td className="num py-2.5 pr-3">{numberText(row.reference)}</td>
              <td className="num py-2.5 pr-3">{numberText(row.absoluteError, 10)}</td>
              <td className="num py-2.5 pr-3">{row.relativeError === null ? "—" : numberText(row.relativeError, 8)}</td>
              <td className="py-2.5 pr-3"><Tag tone={toneForStatus(row.status)}>{row.status}</Tag></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function downloadReport(report: ValidationReport) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.validationId}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function ValidationWorkspace() {
  const [feedSource, setFeedSource] = useState<FeedSource>("paxg");
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [instrumentFilter, setInstrumentFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const feed = useMarketFeed(feedSource);
  const timeframes = useTimeframeData(feedSource, feed);
  const now = useNow(1000);
  const intel = useEconomicIntel(now);
  const research = useResearchEvidence(timeframes, now);
  const history = useValidationHistory();

  useEffect(() => {
    if (selectedId === null && history.reports[0]) setSelectedId(history.reports[0].validationId);
  }, [history.reports, selectedId]);

  const filteredReports = useMemo(() => {
    const term = search.trim().toLowerCase();
    return history.reports.filter((report) => {
      const matchesTerm = !term || [report.validationId, report.signalId, report.source, report.status, report.dataInstrument].some((value) => value.toLowerCase().includes(term));
      const date = report.createdAtUtc.slice(0, 10);
      const matchesStatus = statusFilter === "all" || report.status === statusFilter;
      const matchesInstrument = instrumentFilter === "all" || report.dataInstrument === instrumentFilter;
      return matchesTerm && matchesStatus && matchesInstrument && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
    });
  }, [history.reports, search, statusFilter, instrumentFilter, fromDate, toDate]);

  const selected = filteredReports.find((report) => report.validationId === selectedId) ?? filteredReports[0] ?? null;
  const totals = useMemo(() => history.reports.reduce((counts, report) => {
    counts[report.status]++;
    if (report.comparisons.some((row) => row.status === "FAIL")) counts.mathFailures++;
    return counts;
  }, { VALIDATED: 0, CONDITIONALLY_VALIDATED: 0, INSUFFICIENT_EVIDENCE: 0, REJECTED: 0, VALIDATION_ERROR: 0, mathFailures: 0 }), [history.reports]);

  const runNow = (supersedesValidationId: string | null = null) => {
    if (!feed || !timeframes || now === null || busy || !history.ready) return;
    setBusy(true);
    setRunError(null);
    try {
      const engineInput = buildEngineInput(feed, timeframes, Date.now());
      const signal = generateSignal(engineInput, DEFAULT_CONFIG);
      const report = createValidationReport({ engineInput, signal, eventRisk: intel.risk, researchEvidence: research.evidence, config: DEFAULT_CONFIG, supersedesValidationId });
      if (history.append(report)) setSelectedId(report.validationId);
    } catch (cause) {
      setRunError(cause instanceof Error ? cause.message : "The validation run could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell>
      <main className="mx-auto max-w-[1440px] space-y-4 px-4 pt-5 pb-14 lg:px-8 lg:pt-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="eyebrow flex items-center gap-2"><ShieldCheck className="size-3.5" /> Independent quality control</div>
            <h1 className="mt-2 font-display text-2xl font-semibold">Mathematical validation</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Independent calculations and data checks for the current four-layer analysis. Scores are analytical evidence, never probabilities or trade instructions.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {feed && <ProvenanceBadge provenance={feed.provenance} />}
            <Select value={feedSource} onValueChange={(value) => setFeedSource(value as FeedSource)}>
              <SelectTrigger className="w-[150px]" aria-label="Choose validation data source"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="paxg">Live PAXG</SelectItem>
                <SelectItem value="simulated">Simulator</SelectItem>
              </SelectContent>
            </Select>
            <Button onClick={() => runNow()} disabled={!history.ready || !feed || !timeframes || now === null || busy}>
              <Activity />{busy ? "Checking…" : "Verify current analysis"}
            </Button>
          </div>
        </header>

        {feed?.instrument.includes("PAXG") && <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">Data source is PAXG/USDT, a gold-backed token proxy—not spot XAUUSD.</p>}
        {!history.ready && <p className="text-xs text-muted-foreground">Loading saved reports from this browser…</p>}
        {(runError || history.error) && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{runError ?? history.error}</div>}

        <Panel title="Validation overview" icon={ShieldCheck}>
          <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
            <Count label="Total runs" value={history.reports.length} note="saved here" />
            <Count label="Validated" value={totals.VALIDATED} note="full gates" status="VALIDATED" />
            <Count label="Conditional" value={totals.CONDITIONALLY_VALIDATED} note="disclosed limits" status="CONDITIONALLY_VALIDATED" />
            <Count label="Insufficient" value={totals.INSUFFICIENT_EVIDENCE} note="evidence missing" status="INSUFFICIENT_EVIDENCE" />
            <Count label="Rejected" value={totals.REJECTED} note="critical failure" status="REJECTED" />
            <Count label="Math errors" value={totals.mathFailures} note="failed comparisons" />
          </div>
          <p className="mt-4 border-t border-border pt-3 text-[11px] text-muted-foreground">Counts come only from finalized reports saved in this browser; no sample rows are preloaded.</p>
        </Panel>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Mathematical integrity monitor" icon={Activity}>
            {selected ? <ComparisonTable rows={selected.comparisons} /> : <p className="text-sm text-muted-foreground">Run a verification to compare engine values against independent references.</p>}
          </Panel>
          <Panel title="Data integrity" icon={ShieldAlert}>
            {selected ? (
              <div className="space-y-1">
                {selected.timeframeIntegrity.map((row) => (
                  <div key={row.timeframe} className="grid grid-cols-[54px_1fr_auto] items-start gap-2 border-b border-border py-2.5 last:border-0">
                    <span className="num text-xs font-medium">{row.timeframe}</span>
                    <div className="min-w-0">
                      <div className="text-xs">{row.received} received · {row.invalid} invalid · {row.duplicates} duplicate · {row.outOfOrder} reordered</div>
                      <div className="mt-1 truncate text-[10px] text-muted-foreground">{row.source}{row.missing === null ? " · session gaps not independently classified" : ` · ${row.missing} missing`}</div>
                    </div>
                    <Tag tone={toneForStatus(row.status)}>{row.status}</Tag>
                  </div>
                ))}
                {selected.aggregations.map((row) => <div key={row.timeframe} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-xs"><span>{row.timeframe} aggregation · {row.detail}</span><Tag tone={toneForStatus(row.status)}>{row.status}</Tag></div>)}
              </div>
            ) : <p className="text-sm text-muted-foreground">Provider bars, timestamps and aggregation checks appear after a run.</p>}
          </Panel>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Statistical reliability" icon={Activity}>
            {selected ? (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div><div className="text-[11px] text-muted-foreground">Observed outcomes</div><div className="num mt-1 text-xl font-semibold">{selected.sampleAdequacy.observations}</div></div>
                  <div><div className="text-[11px] text-muted-foreground">Confidence interval</div><div className="num mt-1 text-sm font-semibold">{selected.sampleAdequacy.interval ? `${numberText(selected.sampleAdequacy.interval[0], 3)}–${numberText(selected.sampleAdequacy.interval[1], 3)}` : "Unavailable"}</div></div>
                </div>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{selected.sampleAdequacy.rationale}</p>
                <p className="mt-3 text-[11px] text-muted-foreground">No p-value or performance estimate is shown without labeled, out-of-sample outcomes.</p>
              </>
            ) : <p className="text-sm text-muted-foreground">No signal outcomes are attached to a validation run yet.</p>}
          </Panel>
          <Panel title="Model probability calibration" icon={ShieldCheck}>
            {selected ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">{selected.calibration.modelId ?? "No contributing model"}</span><Tag tone={toneForStatus(selected.calibration.status === "CALIBRATED" ? "PASS" : "UNAVAILABLE")}>{selected.calibration.status.replaceAll("_", " ")}</Tag></div>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{selected.calibration.reason}</p>
                {selected.calibration.status === "CALIBRATED" && <div className="mt-4 grid grid-cols-3 gap-3 text-xs"><Metric label="Brier" value={selected.calibration.brierScore} /><Metric label="Log loss" value={selected.calibration.logLoss} /><Metric label="ECE" value={selected.calibration.expectedCalibrationError} /></div>}
                <p className="mt-3 text-[11px] text-muted-foreground">Analytical score {numberText(selected.analyticalScore, 1)}/100 is not a probability.</p>
              </>
            ) : <p className="text-sm text-muted-foreground">Calibration remains unavailable until independent chronological fit and evaluation data are retained.</p>}
          </Panel>
        </div>

        <Panel title="Signal quality gates" icon={ShieldCheck} action={selected ? <Tag tone={toneForStatus(selected.qualityStatus)}>{selected.qualityStatus.replaceAll("_", " ")}</Tag> : undefined}>
          {selected ? (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs"><Tag tone="muted">{selected.signalOutcome}</Tag><span>{selected.dataInstrument}</span><span className="num text-muted-foreground">Score {numberText(selected.analyticalScore, 1)}/100 · not a probability</span><ProvenanceBadge provenance={selected.provenance} /></div>
              {selected.checks.map((check) => <CheckLine key={check.id} check={check} />)}
              {selected.reasons.length > 0 && <div className="mt-3 space-y-1 text-xs text-warning">{selected.reasons.map((reason) => <p key={reason}>{reason}</p>)}</div>}
              {selected.warnings.length > 0 && <div className="mt-3 space-y-1 text-xs text-muted-foreground">{selected.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>}
            </>
          ) : <p className="text-sm text-muted-foreground">Run an audit to evaluate data, math, score, sample, model and event-risk gates.</p>}
        </Panel>

        <Panel title="Validation history" icon={Activity} action={selected ? <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => runNow(selected.validationId)} disabled={!history.ready || !feed || !timeframes || now === null || busy}><ShieldCheck /> Supersede with fresh run</Button><Button variant="outline" size="sm" onClick={() => downloadReport(selected)}><Download /> Export selected report</Button></div> : undefined}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative"><Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" placeholder="Search reports" aria-label="Search validation reports" /></div>
            <Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Filter by status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{VALIDATION_STATUSES.map((status) => <SelectItem key={status} value={status}>{status.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select>
            <Select value={instrumentFilter} onValueChange={setInstrumentFilter}><SelectTrigger aria-label="Filter by instrument"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All instruments</SelectItem><SelectItem value="PAXG/USDT">PAXG/USDT</SelectItem><SelectItem value="XAUUSD">XAUUSD</SelectItem></SelectContent></Select>
            <Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="From date" />
            <Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="To date" />
          </div>
          <div className="mt-3 divide-y divide-border border-y border-border">
            {filteredReports.map((report) => (
              <Button key={report.validationId} variant="ghost" onClick={() => setSelectedId(report.validationId)} className="h-auto w-full justify-between rounded-none px-2 py-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{report.signalOutcome}</span><Tag tone={toneForStatus(report.status)}>{report.status.replaceAll("_", " ")}</Tag><span className="text-muted-foreground">{report.dataInstrument}</span></span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">{report.validationId} · {dateText(report.createdAtUtc)} · {report.source}{report.supersedesValidationId ? ` · supersedes ${report.supersedesValidationId}` : ""}</span>
                </span>
                <span className="num ml-3 text-xs text-muted-foreground">{report.comparisons.filter((row) => row.status === "PASS").length}/{report.comparisons.length} math checks</span>
              </Button>
            ))}
            {!filteredReports.length && <p className="px-2 py-5 text-sm text-muted-foreground">{history.reports.length ? "No reports match these filters." : "No validation reports have been saved in this browser."}</p>}
          </div>
          {selected && <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-muted-foreground"><span>UTC {selected.createdAtUtc}</span><span>{selected.createdAtIst}</span><span>Dataset {selected.datasetId}</span><span>Fingerprint {selected.inputFingerprint}</span><span>Engine {selected.engineVersion} · Reference {selected.referenceVersion} · Rules {selected.ruleSetVersion}</span>{selected.supersedesValidationId && <span>Supersedes {selected.supersedesValidationId}; the earlier report remains unchanged.</span>}</div>}
          <p className="mt-3 text-[10px] text-muted-foreground">Reports are append-only in this browser. Raw market bars are not stored, and local records are not tamper-proof or shared across devices.</p>
        </Panel>
      </main>
    </AppShell>
  );
}

function Metric({ label, value }: { label: string; value: number | null }) {
  return <div><div className="text-[10px] text-muted-foreground">{label}</div><div className="num mt-1 text-sm font-semibold">{numberText(value)}</div></div>;
}