import { useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { aggregateCandles } from "@/lib/market/candles";
import { anchoredVwap, ema } from "@/lib/analysis/indicators";
import { resolveCssColor } from "@/lib/css-color";
import type { Candle } from "@/lib/market/types";
import { IST_OFFSET_MS } from "@/lib/session";
import { cn } from "@/lib/utils";

type Timeframe = "1m" | "5m";
const IST_SEC = IST_OFFSET_MS / 1000;
// Lightweight Charts renders timestamps as UTC; shift so the axis reads IST.
const toIst = (t: number) => (t + IST_SEC) as UTCTimestamp;

interface SeriesSet {
  candles: ISeriesApi<"Candlestick">;
  ema9: ISeriesApi<"Line">;
  ema21: ISeriesApi<"Line">;
  vwap: ISeriesApi<"Line">;
}

export function MarketChart({ candles, vwapAnchor }: { candles: Candle[]; vwapAnchor: number | null }) {
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<SeriesSet | null>(null);
  const lastKey = useRef<string>("");
  const [ready, setReady] = useState(false);
  const [tf, setTf] = useState<Timeframe>("1m");

  const data = useMemo(() => {
    const bars = tf === "1m" ? candles : aggregateCandles(candles, 300);
    const closes = bars.map((c) => c.close);
    const line = (vals: (number | null)[]) =>
      vals.flatMap((v, i) => (v === null ? [] : [{ time: toIst(bars[i]!.time), value: v }]));
    return {
      bars: bars.map((c) => ({ time: toIst(c.time), open: c.open, high: c.high, low: c.low, close: c.close })),
      ema9: line(ema(closes, 9)),
      ema21: line(ema(closes, 21)),
      vwap: line(anchoredVwap(bars, vwapAnchor ?? bars[0]?.time ?? 0)),
    };
  }, [candles, tf, vwapAnchor]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const lw = await import("lightweight-charts");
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
    if (!ready || !s || data.bars.length === 0) return;
    // Full reset only when the timeframe or the series start changes; otherwise update the tail.
    const key = `${tf}:${data.bars[0]!.time}`;
    if (key !== lastKey.current) {
      s.candles.setData(data.bars);
      s.ema9.setData(data.ema9);
      s.ema21.setData(data.ema21);
      s.vwap.setData(data.vwap);
      lastKey.current = key;
      return;
    }
    const tail = <T,>(arr: T[]) => arr.at(-1);
    const b = tail(data.bars);
    if (b) s.candles.update(b);
    const e9 = tail(data.ema9);
    if (e9) s.ema9.update(e9);
    const e21 = tail(data.ema21);
    if (e21) s.ema21.update(e21);
    const vw = tail(data.vwap);
    if (vw) s.vwap.update(vw);
  }, [data, ready, tf]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
          <Legend className="bg-chart-3" label="EMA 9" />
          <Legend className="bg-chart-4" label="EMA 21" />
          <Legend className="bg-chart-5" label="VWAP" />
          <span className="hidden sm:inline">Times in IST</span>
        </div>
        <div className="flex rounded-full bg-muted p-0.5">
          {(["1m", "5m"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTf(t)}
              className={cn(
                "num rounded-full px-3 py-1 text-[11px] font-semibold transition-colors",
                tf === t ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>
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
