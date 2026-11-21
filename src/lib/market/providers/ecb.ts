/**
 * ECB euro foreign-exchange reference rates (via the keyless Frankfurter API), rebased to USD.
 * Used to compute a dollar index with ICE DXY's published weights. It is an approximation built
 * from once-a-day ECB fixings (~14:15 CET), not the traded ICE index.
 */

export const DXY_CURRENCIES = ["EUR", "JPY", "GBP", "CAD", "SEK", "CHF"] as const;

export const frankfurterUrl = (fromDate: string) => `https://api.frankfurter.dev/v1/${fromDate}..?from=USD&to=${DXY_CURRENCIES.join(",")}`;

export interface UsdIndexRow {
  /** Fixing date, 00:00 UTC. */
  date: number;
  value: number;
}

/**
 * DXY = 50.14348112 × EURUSD^−0.576 × USDJPY^0.136 × GBPUSD^−0.119 × USDCAD^0.091 × USDSEK^0.042 × USDCHF^0.036.
 * `rates` are USD→X (units of X per 1 USD). Returns null when any leg is missing or non-positive.
 */
export function usdIndexFromRates(rates: Record<string, number>): number | null {
  const r = (k: string) => rates[k];
  const legs = DXY_CURRENCIES.map(r);
  if (legs.some((v) => v === undefined || !Number.isFinite(v) || v <= 0)) return null;
  const eurusd = 1 / r("EUR")!;
  const gbpusd = 1 / r("GBP")!;
  return 50.14348112 * eurusd ** -0.576 * r("JPY")! ** 0.136 * gbpusd ** -0.119 * r("CAD")! ** 0.091 * r("SEK")! ** 0.042 * r("CHF")! ** 0.036;
}

export function parseFrankfurterSeries(raw: unknown): UsdIndexRow[] {
  if (!raw || typeof raw !== "object") return [];
  const o = raw as Record<string, unknown>;
  if (o["base"] !== "USD" || !o["rates"] || typeof o["rates"] !== "object") return [];
  const out: UsdIndexRow[] = [];
  for (const [day, v] of Object.entries(o["rates"] as Record<string, unknown>)) {
    const date = Date.parse(`${day}T00:00:00Z`);
    if (!Number.isFinite(date) || !v || typeof v !== "object") continue;
    const value = usdIndexFromRates(v as Record<string, number>);
    if (value !== null) out.push({ date, value });
  }
  return out.sort((a, b) => a.date - b.date);
}
