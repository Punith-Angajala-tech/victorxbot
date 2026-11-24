import { importWithRecovery } from "@/lib/chunk-reload";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { anchoredVwap, ema } from "@/lib/analysis/indicators";
import { resolveCssColor } from "@/lib/css-color";
import type { Candle } from "@/lib/market/types";
import { IST_OFFSET_MS } from "@/lib/session";
import { cn } from "@/lib/utils";

const IST_SEC = IST_OFFSET_MS / 1000;
// Lightweight Charts renders timestamps as UTC; shift so the axis reads IST. Data stays UTC.
const toIst = (t: number) => (t + IST_SEC) as UTCTimestamp;

interface SeriesSet {
  candles: ISeriesApi<"Candlestick">;
  ema9: ISeriesApi<"Line">;
  ema21: ISeriesApi<"Line">;
  vwap: ISeriesApi<"Line">;
}

/**
 * Renders already-aggregated bars. `seriesKey` changes force a full reset (new source
 * or timeframe); otherwise only the tail is updated.
 */
export function MarketChart({
  candles,
  vwapAnchor,
  seriesKey,
  toolbar,
}: {
  candles: Candle[];
  vwapAnchor: number | null;
  seriesKey: string;
  toolbar?: ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<SeriesSet | null>(null);
  const lastKey = useRef<string>("");
  const [ready, setReady] = useState(false);

  const data = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const line = (vals: (number | null)[]) =>
      vals.flatMap((v, i) => (v === null ? [] : [{ time: toIst(candles[i]!.time), value: v }]));
    return {
      bars: candles.map((c) => ({ time: toIst(c.time), open: c.open, high: c.high, low: c.low, close: c.close })),
      ema9: line(ema(closes, 9)),
      ema21: line(ema(closes, 21)),
      vwap: line(anchoredVwap(candles, vwapAnchor ?? candles[0]?.time ?? 0)),
    };
  }, [candles, vwapAnchor]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const lw = await importWithRecovery(() => import("lightweight-charts")).catch(() => null);
      if (!lw) return;
      if (disposed || !el.current) return;
      const text = resolveCssColor("--chart-text");
      const grid = resolveCssColor("--chart-grid");
      const border = resolveCssColor("--border");
      const bull = resolveCssColor("--bull");
      const bear = resolveCssColor("--bear");
      const chart = lw.createChart(el.current, {
        autoSize: true,
        layout: {
          background: { type: lw.ColorType.Solid, color: "rgba(0,0,0,0)" },
          textColor: text,
          fontFamily: "Inter, ui-sans-serif, system-ui",
          fontSize: 11,
          attributionLogo: true,
        },
        grid: { vertLines: { color: grid }, horzLines: { color: grid } },
        rightPriceScale: { borderColor: border },
        timeScale: { borderColor: border, timeVisible: true, secondsVisible: false, rightOffset: 6 },
        crosshair: { mode: lw.CrosshairMode.Normal },
      });
      const lineOpts = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
      seriesRef.current = {
        candles: chart.addSeries(lw.CandlestickSeries, {
          upColor: bull,
          downColor: bear,
          borderVisible: false,
          wickUpColor: bull,
          wickDownColor: bear,
        }),
        ema9: chart.addSeries(lw.LineSeries, { ...lineOpts, color: resolveCssColor("--chart-3") }),
        ema21: chart.addSeries(lw.LineSeries, { ...lineOpts, color: resolveCssColor("--chart-4") }),
        vwap: chart.addSeries(lw.LineSeries, { ...lineOpts, color: resolveCssColor("--chart-5"), lineStyle: lw.LineStyle.Dashed }),
      };
      chartRef.current = chart;
      setReady(true);
    })();
    return () => {
      disposed = true;
      chartRef.current?.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const s = seriesRef.current;
    if (!ready || !s) return;
    const key = `${seriesKey}:${data.bars[0]?.time ?? "empty"}`;
    if (key !== lastKey.current) {
      s.candles.setData(data.bars);
      s.ema9.setData(data.ema9);
      s.ema21.setData(data.ema21);
      s.vwap.setData(data.vwap);
      chartRef.current?.timeScale().fitContent();
      lastKey.current = key;
      return;
    }
    const b = data.bars.at(-1);
    if (b) s.candles.update(b);
    const e9 = data.ema9.at(-1);
    if (e9) s.ema9.update(e9);
    const e21 = data.ema21.at(-1);
    if (e21) s.ema21.update(e21);
    const vw = data.vwap.at(-1);
    if (vw) s.vwap.update(vw);
  }, [data, ready, seriesKey]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
          <Legend className="bg-chart-3" label="EMA 9" />
          <Legend className="bg-chart-4" label="EMA 21" />
          <Legend className="bg-chart-5" label="VWAP" />
          <span className="hidden sm:inline">Times in IST</span>
        </div>
        {toolbar}
      </div>
      <div ref={el} className="min-h-[320px] flex-1" aria-label="XAUUSD candlestick chart" />
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("h-0.5 w-3 rounded-full", className)} />
      {label}
    </span>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex rounded-full bg-muted p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "num rounded-full px-3 py-1 text-[11px] font-semibold transition-colors",
            value === o.value ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
