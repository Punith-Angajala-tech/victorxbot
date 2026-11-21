/** US Treasury daily par yield curve (nominal) and real yield curve, official end-of-day CSVs. */

export const treasuryCsvUrl = (year: number, kind: "nominal" | "real") =>
  `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=${
    kind === "nominal" ? "daily_treasury_yield_curve" : "daily_treasury_real_yield_curve"
  }&field_tdr_date_value=${year}&page&_format=csv`;

export interface YieldRow {
  /** Observation date, 00:00 UTC. */
  date: number;
  y2: number | null;
  y10: number | null;
  /** 10-year TIPS real yield. */
  real10: number | null;
}

function splitCsvLine(line: string): string[] {
  return line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
}

/** Parse a Treasury CSV into date → column values. Unparseable rows and blank cells are skipped / null. */
export function parseTreasuryCsv(csv: string, columns: string[]): { date: number; values: Record<string, number | null> }[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const idx = columns.map((c) => header.indexOf(c.toLowerCase()));
  const out: { date: number; values: Record<string, number | null> }[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0] ?? "");
    if (!m) continue;
    const date = Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
    const values: Record<string, number | null> = {};
    columns.forEach((c, i) => {
      const j = idx[i]!;
      const n = j >= 0 && cells[j] !== "" ? Number(cells[j]) : NaN;
      values[c] = Number.isFinite(n) ? n : null;
    });
    out.push({ date, values });
  }
  return out.sort((a, b) => a.date - b.date);
}

/** Join nominal (2Y, 10Y) and real (10Y) curves on date. Dates missing from either side keep nulls. */
export function mergeYieldCurves(nominalCsv: string, realCsv: string | null): YieldRow[] {
  const nominal = parseTreasuryCsv(nominalCsv, ["2 Yr", "10 Yr"]);
  const real = new Map((realCsv ? parseTreasuryCsv(realCsv, ["10 YR"]) : []).map((r) => [r.date, r.values["10 YR"] ?? null]));
  return nominal.map((r) => ({ date: r.date, y2: r.values["2 Yr"] ?? null, y10: r.values["10 Yr"] ?? null, real10: real.get(r.date) ?? null }));
}
