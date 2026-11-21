import { createRng, type Rng } from "./rng";
import { round2, type Candle, type Tick } from "./types";

export const SIMULATED_SOURCE = "VICTOR-X seeded simulator (not market data)";

interface GenerateOptions {
  count: number;
  intervalSec: number;
  endTimeSec: number;
  startPrice: number;
}

/** Random-walk bars with slowly switching drift regimes. Purely synthetic. */
export function generateCandles(rng: Rng, opts: GenerateOptions): Candle[] {
  const { count, intervalSec, endTimeSec, startPrice } = opts;
  const out: Candle[] = [];
  let price = startPrice;
  let drift = 0;
  const firstTime = Math.floor(endTimeSec / intervalSec) * intervalSec - (count - 1) * intervalSec;

  for (let i = 0; i < count; i++) {
    if (i % 60 === 0) drift = (rng.next() - 0.5) * 0.16;
    const open = price;
    let high = open;
    let low = open;
    for (let s = 0; s < 6; s++) {
      price += drift + rng.gaussian() * 0.35;
      high = Math.max(high, price);
      low = Math.min(low, price);
    }
    out.push({
      time: firstTime + i * intervalSec,
      open: round2(open),
      high: round2(high),
      low: round2(low),
      close: round2(price),
      volume: Math.round(40 + rng.next() * 260),
    });
  }
  return out;
}

/** Simulated quote stream continuing from a generated history. Occasionally re-delivers a tick to exercise duplicate filtering. */
export class SimulatedXauFeed {
  readonly history: Candle[];
  private rng: Rng;
  private price: number;

  constructor({ seed, nowMs, count = 600, startPrice = 4000 }: { seed: number; nowMs: number; count?: number; startPrice?: number }) {
    this.rng = createRng(seed);
    this.history = generateCandles(this.rng, {
      count,
      intervalSec: 60,
      endTimeSec: Math.floor(nowMs / 1000),
      startPrice,
    });
    this.price = this.history.at(-1)?.close ?? startPrice;
  }

  nextTicks(nowMs: number): Tick[] {
    this.price += this.rng.gaussian() * 0.12;
    const spread = 0.22 + this.rng.next() * 0.12;
    const tick: Tick = {
      time: nowMs,
      bid: round2(this.price - spread / 2),
      ask: round2(this.price + spread / 2),
    };
    return this.rng.next() < 0.08 ? [tick, { ...tick }] : [tick];
  }
}
