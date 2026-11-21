import { TF_SECONDS, type Timeframe } from "../engine/types";
import type { Candle, Provenance } from "../market/types";
import { validateCandle } from "../market/validation";
import { hashString, rng } from "./math";

/** A research dataset. Historical evaluation always runs on one of these, never on the live stream. */
export interface QuantDataset {
  id: string;
  label: string;
  source: string;
  provenance: Provenance;
  timeframe: Timeframe;
  candles: Candle[];
  /** Content hash of the bars — identical data gives an identical id. */
  hash: string;
  retrievedAt: number | null;
  note: string;
}

export interface DatasetQuality {
  bars: number;
  invalid: number;
  duplicates: number;
  outOfOrder: number;
  gaps: number;
  missingBars: number;
  ok: boolean;
  issues: string[];
}

export function datasetHash(candles: Candle[]): string {
  let s = "";
  for (const c of candles) s += `${c.time},${c.open},${c.high},${c.low},${c.close},${c.volume};`;
  return hashString(s);
}

export function makeDataset(p: Omit<QuantDataset, "id" | "hash">): QuantDataset {
  const hash = datasetHash(p.candles);
  const first = p.candles[0]?.time ?? 0;
  const last = p.candles.at(-1)?.time ?? 0;
  const slug = p.source.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 24);
  return { ...p, hash, id: `ds-${slug}-${p.timeframe}-${first}-${last}-${hash}` };
}

/** Validate and clean a dataset: invalid, duplicate and out-of-order bars are removed and counted; gaps are reported, never filled. */
export function validateDataset(ds: QuantDataset): { dataset: QuantDataset; quality: DatasetQuality } {
  const interval = TF_SECONDS[ds.timeframe];
  let invalid = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  const clean: Candle[] = [];
  for (const c of ds.candles) {
    if (validateCandle(c).length) {
      invalid++;
      continue;
    }
    const last = clean.at(-1);
    if (last && c.time === last.time) {
      duplicates++;
      continue;
    }
    if (last && c.time < last.time) {
      outOfOrder++;
      continue;
    }
    clean.push(c);
  }
  let gaps = 0;
  let missingBars = 0;
  for (let i = 1; i < clean.length; i++) {
    const step = clean[i]!.time - clean[i - 1]!.time;
    if (step > interval) {
      gaps++;
      missingBars += Math.round(step / interval) - 1;
    }
  }
  const issues: string[] = [];
  if (invalid) issues.push(`${invalid} invalid bars removed`);
  if (duplicates) issues.push(`${duplicates} duplicate bars removed`);
  if (outOfOrder) issues.push(`${outOfOrder} out-of-order bars removed`);
  if (gaps) issues.push(`${gaps} gaps (${missingBars} missing bars, not filled)`);
  const dataset = clean.length === ds.candles.length ? ds : makeDataset({ ...ds, candles: clean });
  return { dataset, quality: { bars: clean.length, invalid, duplicates, outOfOrder, gaps, missingBars, ok: invalid + duplicates + outOfOrder === 0, issues } };
}

export function aggregate(candles: Candle[], timeframe: Timeframe): Candle[] {
  const interval = TF_SECONDS[timeframe];
  const expected = interval / 60;
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let count = 0;
  const flush = () => {
    if (cur && count === expected) out.push(cur);
  };
  for (const c of candles) {
    const b = Math.floor(c.time / interval) * interval;
    if (cur && cur.time === b) {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
      count++;
    } else {
      flush();
      cur = { ...c, time: b };
      count = 1;
    }
  }
  flush();
  return out;
}

/**
 * Regime-switching synthetic gold series for method validation only. Labelled simulated
 * everywhere; results on it say nothing about real markets.
 */
export function simulatedDataset(seed = 7, bars = 3000, timeframe: Timeframe = "5m"): QuantDataset {
  const r = rng(seed);
  const gauss = () => {
    const u = Math.max(1e-12, r());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  };
  const interval = TF_SECONDS[timeframe];
  const start = 1_790_000_000 - (1_790_000_000 % interval);
  let price = 4000;
  let drift = 0;
  let vol = 0.0012;
  const candles: Candle[] = [];
  for (let i = 0; i < bars; i++) {
    if (i % 200 === 0) {
      const k = r();
      drift = k < 0.33 ? 0.00012 : k < 0.66 ? -0.00012 : 0;
      vol = 0.0006 + r() * 0.0014;
    }
    const open = price;
    const ret = drift + vol * gauss();
    const close = open * Math.exp(ret);
    const high = Math.max(open, close) * (1 + Math.abs(gauss()) * vol * 0.5);
    const low = Math.min(open, close) * (1 - Math.abs(gauss()) * vol * 0.5);
    candles.push({ time: start + i * interval, open: +open.toFixed(2), high: +high.toFixed(2), low: +low.toFixed(2), close: +close.toFixed(2), volume: Math.round(50 + r() * 100) });
    price = close;
  }
  // Rounding can push open/close outside high/low by a cent; restore the envelope.
  for (const c of candles) {
    c.high = Math.max(c.high, c.open, c.close);
    c.low = Math.min(c.low, c.open, c.close);
  }
  return makeDataset({ label: `Simulated regime-switching gold (${timeframe}, seed ${seed})`, source: "VICTOR-X simulator", provenance: "simulated", timeframe, candles, retrievedAt: null, note: "Synthetic data for validating the research methods. Not market data." });
}

export function fixtureRowsToCandles(rows: number[][]): Candle[] {
  return rows.map((r) => ({ time: r[0]!, open: r[1]!, high: r[2]!, low: r[3]!, close: r[4]!, volume: r[5]! }));
}
