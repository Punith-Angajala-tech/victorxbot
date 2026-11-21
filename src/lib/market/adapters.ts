import type { Provenance } from "./types";

export type AdapterImplementation = "active" | "implemented" | "planned";

export interface DataAdapterInfo {
  id: "sim" | "binance" | "ctrader" | "dukascopy" | "finnhub" | "forexfactory" | "tv";
  name: string;
  role: string;
  provenance: Provenance;
  implementation: AdapterImplementation;
  /** What still has to happen before this adapter can deliver data. */
  requirement: string | null;
}

/**
 * Registry of independent data adapters. Runtime status (credentials present,
 * selected feed) is layered on top in the UI — nothing here claims a live feed.
 */
export const DATA_ADAPTERS: DataAdapterInfo[] = [
  { id: "binance", name: "Binance PAXG/USDT", role: "Live gold-proxy quotes & 1m bars", provenance: "live", implementation: "active", requirement: null },
  { id: "sim", name: "Seeded simulator", role: "Development quotes & bars", provenance: "simulated", implementation: "active", requirement: null },
  { id: "finnhub", name: "Finnhub", role: "Macro news", provenance: "live", implementation: "active", requirement: "API key" },
  { id: "forexfactory", name: "Forex Factory", role: "Weekly economic calendar", provenance: "live", implementation: "active", requirement: null },
  { id: "dukascopy", name: "Dukascopy", role: "Historical 1m candles", provenance: "historical", implementation: "implemented", requirement: null },
  {
    id: "ctrader",
    name: "cTrader Open API",
    role: "Live bid/ask ticks",
    provenance: "live",
    implementation: "implemented",
    requirement: "Credentials + an always-on server relay to hold the socket",
  },
  { id: "tv", name: "TradingView Lightweight Charts", role: "Visualization", provenance: "simulated", implementation: "active", requirement: null },
];
