import { useEffect, useMemo, useState } from "react";
import { completedOnly } from "@/lib/engine/timeframes";
import { TIMEFRAMES, type Timeframe, type TimeframeInput } from "@/lib/engine/types";
import { researchEvidence, type ResearchEvidence } from "@/lib/quant/integration";
import { emptyRegistry, type RegistryState } from "@/lib/quant/registry";
import { browserStore } from "@/lib/quant/store";

/** Supplementary evidence from the active validated research model, recomputed when a bar closes. */
export function useResearchEvidence(timeframes: Record<Timeframe, TimeframeInput> | null, now: number | null): { evidence: ResearchEvidence | null; registry: RegistryState } {
  const [registry, setRegistry] = useState<RegistryState>(emptyRegistry());
  useEffect(() => {
    const load = () => setRegistry(browserStore().load<RegistryState>("registry") ?? emptyRegistry());
    load();
    window.addEventListener("storage", load);
    return () => window.removeEventListener("storage", load);
  }, []);
  const minute = now === null ? null : Math.floor(now / 60_000);
  const evidence = useMemo(() => {
    if (!timeframes || minute === null || !registry.activeId) return null;
    const byTf: Partial<Record<Timeframe, TimeframeInput["candles"]>> = {};
    for (const tf of TIMEFRAMES) byTf[tf] = completedOnly(timeframes[tf].candles, tf, minute * 60_000);
    const ev = researchEvidence(registry, byTf, minute * 60_000);
    const tf = ev?.timeframe as Timeframe | undefined;
    if (ev && tf && timeframes[tf]?.provenance === "simulated") return { ...ev, status: "rejected" as const, probabilityUp: null, direction: null, reason: "Current feed is simulated — model evidence only applies to recorded market data" };
    return ev;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, minute, timeframes?.["1m"].fetchedAt]);
  return { evidence, registry };
}
