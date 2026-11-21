export type Bias = "bullish" | "bearish" | "neutral";

export interface Metric {
  label: string;
  value: string;
  tone?: "bull" | "bear" | "warn" | "muted" | undefined;
}

export interface LayerResult<TData> {
  id: "A" | "B" | "C" | "D";
  name: string;
  bias: Bias;
  pass: boolean;
  summary: string;
  metrics: Metric[];
  /** Raw calculation outputs, exposed for testing and the validation views. */
  data: TData;
}
