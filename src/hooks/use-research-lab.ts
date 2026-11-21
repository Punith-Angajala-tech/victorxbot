import { useCallback, useEffect, useRef, useState } from "react";
import fixture from "@/lib/quant/datasets/paxg-1m-2026-11-18_20.json";
import { completedOnly } from "@/lib/engine/timeframes";
import type { Timeframe } from "@/lib/engine/types";
import { fetchBinanceKlines } from "@/lib/market/providers/binance";
import { fixtureRowsToCandles, makeDataset, simulatedDataset, type QuantDataset } from "@/lib/quant/datasets";
import { experimentId, type ExperimentInput, type ExperimentRecord } from "@/lib/quant/experiment";
import { activate, archive, decide, emptyRegistry, registerCandidate, rollback, type RegistryState } from "@/lib/quant/registry";
import { browserStore } from "@/lib/quant/store";

export interface DatasetOption {
  key: string;
  label: string;
  provenance: "historical" | "simulated";
  description: string;
  load: () => Promise<QuantDataset>;
}

const binance = (tf: Timeframe, label: string): DatasetOption => ({
  key: `binance-${tf}`,
  label,
  provenance: "historical",
  description: `Last 1,000 completed PAXG/USDT ${tf} bars downloaded from Binance at run time (historical snapshot — the forming bar is dropped).`,
  load: async () => {
    const now = Date.now();
    const candles = completedOnly(await fetchBinanceKlines(tf, 1000), tf, now);
    return makeDataset({ label: `Binance PAXG/USDT ${tf} · ${candles.length} bars`, source: "Binance PAXG/USDT klines", provenance: "historical", timeframe: tf, candles, retrievedAt: now, note: "PAXG is a gold-backed token used as an XAUUSD proxy." });
  },
});

export const DATASETS: DatasetOption[] = [
  {
    key: "fixture-1m",
    label: "PAXG 1m · 18–20 Nov 2026 (stored)",
    provenance: "historical",
    description: "3,000 real PAXG/USDT 1m bars stored with the app — fully reproducible. Enables the four-layer engine in ensemble research.",
    load: async () => makeDataset({ label: "PAXG/USDT 1m · 18–20 Nov 2026", source: "Binance PAXG/USDT klines (stored)", provenance: "historical", timeframe: "1m", candles: fixtureRowsToCandles((fixture as { rows: number[][] }).rows), retrievedAt: Date.UTC(2026, 10, 21), note: "Stored research fixture." }),
  },
  binance("5m", "Binance PAXG 5m · last 1,000 bars"),
  binance("15m", "Binance PAXG 15m · last 1,000 bars"),
  binance("1h", "Binance PAXG 1h · last 1,000 bars"),
  { key: "sim-5m", label: "Simulated 5m · 3,000 bars", provenance: "simulated", description: "Seeded regime-switching synthetic series for checking the methods. Not market data and cannot be promoted.", load: async () => simulatedDataset(7, 3000, "5m") },
];

export interface RunState {
  status: "idle" | "loading" | "running" | "completed" | "failed" | "cancelled" | "duplicate";
  stage: string;
  progress: number;
  error: string | null;
  datasetLabel: string | null;
  experimentId: string | null;
}

const MAX_STORED = 5;
const IDLE: RunState = { status: "idle", stage: "", progress: 0, error: null, datasetLabel: null, experimentId: null };

/** Research lab state: experiments (run in a Web Worker), stored locally, and the model registry. */
export function useResearchLab() {
  const store = useRef(browserStore());
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [registry, setRegistry] = useState<RegistryState>(emptyRegistry());
  const [run, setRun] = useState<RunState>(IDLE);
  const [hydrated, setHydrated] = useState(false);
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    setExperiments(store.current.load<ExperimentRecord[]>("experiments") ?? []);
    setRegistry(store.current.load<RegistryState>("registry") ?? emptyRegistry());
    setHydrated(true);
    return () => worker.current?.terminate();
  }, []);

  const saveExperiments = useCallback((list: ExperimentRecord[]) => {
    let keep = list.slice(0, MAX_STORED);
    while (keep.length) {
      try {
        store.current.save("experiments", keep);
        break;
      } catch {
        keep = keep.slice(0, -1);
      }
    }
    setExperiments(list.slice(0, MAX_STORED));
  }, []);

  const updateRegistry = useCallback((f: (s: RegistryState) => RegistryState) => {
    setRegistry((prev) => {
      const next = f(prev);
      store.current.save("registry", next);
      return next;
    });
  }, []);

  const start = useCallback(
    async (option: DatasetOption, input: ExperimentInput) => {
      if (worker.current) return;
      setRun({ ...IDLE, status: "loading", stage: "Loading dataset", datasetLabel: option.label });
      let ds: QuantDataset;
      try {
        ds = await option.load();
      } catch (e) {
        setRun({ ...IDLE, status: "failed", error: e instanceof Error ? e.message : "Dataset unavailable", datasetLabel: option.label });
        return;
      }
      const id = experimentId(ds, input);
      if (experiments.some((x) => x.id === id && x.status === "completed")) {
        setRun({ ...IDLE, status: "duplicate", experimentId: id, datasetLabel: ds.label, stage: "Identical experiment already exists — showing stored result" });
        return;
      }
      const w = new Worker(new URL("../workers/research.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      setRun({ ...IDLE, status: "running", stage: "Starting", datasetLabel: ds.label, experimentId: id });
      w.onmessage = (ev: MessageEvent<{ type: string; stage?: string; progress?: number; record?: ExperimentRecord; message?: string }>) => {
        const m = ev.data;
        if (m.type === "progress") setRun((r) => ({ ...r, stage: m.stage ?? r.stage, progress: m.progress ?? r.progress }));
        else if (m.type === "done" && m.record) {
          const rec = { ...m.record, finishedAt: Date.now() };
          setExperiments((list) => {
            const next = [rec, ...list.filter((x) => x.id !== rec.id)];
            queueMicrotask(() => saveExperiments(next));
            return next;
          });
          setRun((r) => ({ ...r, status: "completed", stage: "Completed", progress: 1 }));
          w.terminate();
          worker.current = null;
        } else if (m.type === "error") {
          setRun((r) => ({ ...r, status: "failed", error: m.message ?? "Experiment failed" }));
          w.terminate();
          worker.current = null;
        }
      };
      w.onerror = (e) => {
        setRun((r) => ({ ...r, status: "failed", error: e.message || "Worker error" }));
        w.terminate();
        worker.current = null;
      };
      w.postMessage({ type: "run", dataset: ds, input, nowMs: Date.now() });
    },
    [experiments, saveExperiments],
  );

  const cancel = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    setRun((r) => ({ ...r, status: "cancelled", stage: "Cancelled" }));
  }, []);

  const remove = useCallback((id: string) => saveExperiments(experiments.filter((e) => e.id !== id)), [experiments, saveExperiments]);

  const registry_ = {
    state: registry,
    register: (rec: ExperimentRecord) => rec.candidate && updateRegistry((s) => registerCandidate(s, rec.candidate!, Date.now())),
    decide: (modelId: string, by: string, confirmed: boolean) => updateRegistry((s) => decide(s, modelId, { by, confirmed }, Date.now())),
    activate: (modelId: string) => updateRegistry((s) => activate(s, modelId, Date.now())),
    rollback: () => updateRegistry((s) => rollback(s, Date.now())),
    archive: (modelId: string) => updateRegistry((s) => archive(s, modelId, Date.now())),
  };

  return { hydrated, experiments, run, start, cancel, remove, registry: registry_ };
}
