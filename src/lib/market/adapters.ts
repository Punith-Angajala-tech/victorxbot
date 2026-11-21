import type { Provenance } from "./types";

export type AdapterStatus = "active" | "not-connected" | "degraded";

export interface DataAdapterInfo {
  id: string;
  name: string;
  role: string;
  provenance: Provenance;
  status: AdapterStatus;
  /** Server-side only: keys never reach the browser. */
  requiresSecret: boolean;
}

/**
 * Registry of independent data adapters. Only the simulator is active until each
 * external feed is connected server-side and verified.
 */
export const DATA_ADAPTERS: DataAdapterInfo[] = [
  { id: "sim", name: "Seeded simulator", role: "Development quotes & bars", provenance: "simulated", status: "active", requiresSecret: false },
  { id: "ctrader", name: "cTrader Open API", role: "Live market data", provenance: "live", status: "not-connected", requiresSecret: true },
  { id: "dukascopy", name: "Dukascopy", role: "Historical candles", provenance: "historical", status: "not-connected", requiresSecret: false },
  { id: "finnhub", name: "Finnhub", role: "Macro news & sentiment", provenance: "live", status: "not-connected", requiresSecret: true },
  { id: "tv", name: "TradingView Lightweight Charts", role: "Visualization", provenance: "simulated", status: "active", requiresSecret: false },
];
