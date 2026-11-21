import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { AppShell } from "@/components/vx/AppShell";
import { PatternsSection, StatisticsSection } from "@/components/quant/analysis-sections";
import { ResearchControls } from "@/components/quant/controls";
import { MLSection, RegistrySection, WalkForwardSection } from "@/components/quant/model-sections";
import { Empty } from "@/components/quant/shared";
import { OverviewSection, PerformanceSection, ReportsSection, StrategyLab } from "@/components/quant/strategy-sections";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DATASETS, useResearchLab } from "@/hooks/use-research-lab";

export const Route = createFileRoute("/research")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Research Lab — Quantitative Gold Research" },
      { name: "description", content: "Reproducible statistical, strategy, pattern and machine-learning research on PAXG gold-proxy history with walk-forward validation and a model registry." },
      { property: "og:title", content: "VICTOR-X Research Lab" },
      { property: "og:description", content: "Walk-forward validated quantitative research on gold-proxy data — honest metrics, no performance promises." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResearchPage,
});

const TABS = [
  ["overview", "Overview"],
  ["strategies", "Strategy lab"],
  ["statistics", "Statistics"],
  ["patterns", "Patterns"],
  ["ml", "ML lab"],
  ["walkforward", "Walk-forward"],
  ["performance", "Performance"],
  ["registry", "Model registry"],
  ["reports", "Reports"],
] as const;

function ResearchPage() {
  const lab = useResearchLab();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<string>("overview");
  useEffect(() => {
    if (lab.run.experimentId && (lab.run.status === "completed" || lab.run.status === "duplicate")) setSelectedId(lab.run.experimentId);
  }, [lab.run.status, lab.run.experimentId]);
  const exp = lab.experiments.find((e) => e.id === selectedId) ?? lab.experiments[0] ?? null;
  const needsExp = (node: React.ReactNode) => (exp ? node : <Empty>Run an experiment to see results here.</Empty>);
  return (
    <AppShell>
      <main className="mx-auto max-w-[1400px] space-y-4 px-4 pt-4 pb-16 lg:px-8 lg:pt-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Quantitative research lab</h1>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">Feature engineering, statistics, strategy and pattern research, baseline models and walk-forward validation on recorded data. Results describe the past sample only — they are not predictions or performance promises.</p>
          </div>
          {exp && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <ProvenanceBadge provenance={exp.dataset.provenance} />
              <Tag tone="muted">{exp.dataset.label}</Tag>
              <Tag tone="muted">{exp.id}</Tag>
            </div>
          )}
        </header>
        {exp?.dataset.provenance === "historical" && <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] text-warning">PAXG/USDT is a gold-backed token used as an XAUUSD proxy — it is not spot gold. Findings may not transfer to XAUUSD.</p>}
        {exp?.dataset.provenance === "simulated" && <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] text-warning">Simulated data: this experiment tests the methods only. Nothing here describes the gold market, and models from it cannot be promoted.</p>}
        <ResearchControls datasets={DATASETS} run={lab.run} onStart={lab.start} onCancel={lab.cancel} />
        {lab.run.status === "duplicate" && <p className="text-[11px] text-muted-foreground">{lab.run.stage}.</p>}
        <Tabs value={tab} onValueChange={setTab}>
          <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
            <TabsList className="h-auto">
              {TABS.map(([v, l]) => (
                <TabsTrigger key={v} value={v} className="text-xs">
                  {l}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value="overview" className="mt-4">
            {lab.hydrated && <OverviewSection experiments={lab.experiments} registry={lab.registry.state} run={lab.run} selected={exp} onSelect={setSelectedId} onRemove={lab.remove} />}
          </TabsContent>
          <TabsContent value="strategies" className="mt-4">{needsExp(exp && <StrategyLab key={exp.id} exp={exp} />)}</TabsContent>
          <TabsContent value="statistics" className="mt-4">{needsExp(exp && <StatisticsSection exp={exp} />)}</TabsContent>
          <TabsContent value="patterns" className="mt-4">{needsExp(exp && <PatternsSection key={exp.id} exp={exp} />)}</TabsContent>
          <TabsContent value="ml" className="mt-4">{needsExp(exp && <MLSection exp={exp} />)}</TabsContent>
          <TabsContent value="walkforward" className="mt-4">{needsExp(exp && <WalkForwardSection key={exp.id} exp={exp} />)}</TabsContent>
          <TabsContent value="performance" className="mt-4">{needsExp(exp && <PerformanceSection key={exp.id} exp={exp} />)}</TabsContent>
          <TabsContent value="registry" className="mt-4">
            <RegistrySection exp={exp} registry={lab.registry.state} actions={lab.registry} />
          </TabsContent>
          <TabsContent value="reports" className="mt-4">{needsExp(exp && <ReportsSection exp={exp} />)}</TabsContent>
        </Tabs>
      </main>
    </AppShell>
  );
}
