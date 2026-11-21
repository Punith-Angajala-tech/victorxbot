import type { ReactNode } from "react";
import { Tag } from "@/components/vx/Badges";
import { cn } from "@/lib/utils";

export const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
export const bps = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 1e4).toFixed(d)} bp`);
export const num = (v: number | null | undefined, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(d));
export const ci = (c: [number, number] | null | undefined, f: (v: number) => string) => (c ? `${f(c[0])} – ${f(c[1])}` : "—");
export const utc = (s: number | null | undefined) => (s === null || s === undefined || !s ? "—" : new Date(s * 1000).toISOString().slice(0, 16).replace("T", " "));

export const CHART = {
  bull: "var(--bull)",
  bear: "var(--bear)",
  info: "var(--info)",
  warn: "var(--warning)",
  muted: "var(--muted-foreground)",
  grid: "var(--hairline)",
  primary: "var(--primary)",
};

export const tooltipStyle = {
  contentStyle: { background: "var(--popover)", border: "1px solid var(--hairline)", borderRadius: 12, fontSize: 11, color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
  itemStyle: { color: "var(--foreground)" },
};

export function Stat({ label, value, sub, tone, className }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "bull" | "bear" | "warn" | undefined; className?: string }) {
  return (
    <div className={cn("min-w-0 rounded-xl bg-muted/60 px-3 py-2", className)}>
      <div className="truncate text-[10px] tracking-wider text-muted-foreground uppercase">{label}</div>
      <div className={cn("num mt-0.5 truncate text-sm font-semibold", tone === "bull" && "text-bull", tone === "bear" && "text-bear", tone === "warn" && "text-warning")}>{value}</div>
      {sub !== undefined && <div className="truncate text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-hairline px-6 py-10 text-center text-sm text-muted-foreground">{children}</div>;
}

export function SampleTag({ ok, n, min }: { ok: boolean; n: number; min?: number }) {
  return <Tag tone={ok ? "bull" : "warn"}>{ok ? `n ${n}` : `n ${n}${min ? ` < ${min}` : ""} · small`}</Tag>;
}

export function Source({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">{children}</p>;
}

export function DataTable({ head, rows, className }: { head: ReactNode[]; rows: ReactNode[][]; className?: string }) {
  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className="w-full min-w-max text-[11px]">
        <thead className="text-muted-foreground">
          <tr className="text-left">
            {head.map((h, i) => (
              <th key={i} className={cn("px-2 py-1.5 font-medium", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="num">
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-hairline">
              {r.map((c, j) => (
                <td key={j} className={cn("px-2 py-1.5", j > 0 && "text-right")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
