import { GOLD_RULES, type GoldRule, type MacroFactor } from "../news";

/**
 * Gold sentiment from verified headline text.
 *
 * METHOD (documented so every number can be reproduced):
 * 1. Each GOLD_RULES cue found in the headline adds its weight; cues found only in the summary add half.
 *    `bull` = sum of positive weights, `bear` = sum of |negative weights|, `total` = bull + bear.
 * 2. Classification:
 *    - no cue at all                                     → Insufficient evidence (no confidence)
 *    - bull ≥ 0.2 and bear ≥ 0.2 and agreement < 0.5     → Mixed
 *    - |bull − bear| < 0.2                               → Neutral
 *    - otherwise the sign of bull − bear                 → Bullish / Bearish for gold
 *    where agreement = |bull − bear| / total.
 * 3. Confidence (0–85 %) = evidence × clarity × 100, where
 *    evidence = min(1, total / 0.8) — how much directional language there is,
 *    clarity  = agreement (bull/bear), 1 − agreement (mixed), 1 − |net| / 0.2 (neutral).
 *    The 85 % cap reflects that keyword reading cannot be certain. It is a measure of how clearly the
 *    text points one way, not a probability that gold will move.
 */

export type GoldSentiment = "bullish" | "bearish" | "neutral" | "mixed" | "insufficient";

export const SENTIMENT_LABEL: Record<GoldSentiment, string> = {
  bullish: "Bullish for gold",
  bearish: "Bearish for gold",
  neutral: "Neutral",
  mixed: "Mixed",
  insufficient: "Insufficient evidence",
};

export const SENTIMENT_RULES = { minSide: 0.2, mixedAgreement: 0.5, neutralNet: 0.2, evidenceSaturation: 0.8, confidenceCap: 85, summaryWeight: 0.5 };

export interface CueHit {
  rule: GoldRule;
  weight: number;
  inHeadline: boolean;
}

export interface SentimentReading {
  sentiment: GoldSentiment;
  /** 0–85, null for insufficient evidence. */
  confidence: number | null;
  bull: number;
  bear: number;
  cues: CueHit[];
  factors: MacroFactor[];
  explanation: string;
}

export function findCues(headline: string, summary = ""): CueHit[] {
  const hits: CueHit[] = [];
  for (const rule of GOLD_RULES) {
    if (rule.re.test(headline)) hits.push({ rule, weight: rule.weight, inHeadline: true });
    else if (summary && rule.re.test(summary)) hits.push({ rule, weight: rule.weight * SENTIMENT_RULES.summaryWeight, inHeadline: false });
  }
  return hits;
}

/** Classify bull/bear evidence sums with the documented thresholds. */
export function classifyEvidence(bull: number, bear: number): { sentiment: GoldSentiment; confidence: number | null } {
  const r = SENTIMENT_RULES;
  const total = bull + bear;
  if (total <= 1e-9) return { sentiment: "insufficient", confidence: null };
  const net = bull - bear;
  const agreement = Math.abs(net) / total;
  const evidence = Math.min(1, total / r.evidenceSaturation);
  const pct = (clarity: number) => Math.min(r.confidenceCap, Math.round(evidence * clarity * 100));
  if (bull >= r.minSide && bear >= r.minSide && agreement < r.mixedAgreement) return { sentiment: "mixed", confidence: pct(1 - agreement) };
  if (Math.abs(net) < r.neutralNet) return { sentiment: "neutral", confidence: pct(1 - Math.abs(net) / r.neutralNet) };
  return { sentiment: net > 0 ? "bullish" : "bearish", confidence: pct(agreement) };
}

function explain(sentiment: GoldSentiment, cues: CueHit[], topics: string[]): string {
  const pos = cues.filter((c) => c.weight > 0);
  const neg = cues.filter((c) => c.weight < 0);
  const list = (cs: CueHit[]) => cs.map((c) => c.rule.label).join(", ");
  switch (sentiment) {
    case "insufficient":
      return topics.length ? `Mentions ${topics.join(", ").toLowerCase()} but contains no directional language for gold.` : "No directional language for gold.";
    case "mixed":
      return `Cues point both ways — supportive: ${list(pos)}; headwinds: ${list(neg)}.`;
    case "neutral":
      return `Only weak or offsetting cues (${list(cues)}).`;
    default: {
      const lead = sentiment === "bullish" ? pos : neg;
      const top = [...lead].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))[0];
      return `${list(lead)}${top ? ` — ${top.rule.why}` : ""}.${(sentiment === "bullish" ? neg : pos).length ? ` Offset partly by ${list(sentiment === "bullish" ? neg : pos)}.` : ""}`;
    }
  }
}

export function readSentiment(headline: string, summary = "", topicLabels: string[] = []): SentimentReading {
  const cues = findCues(headline, summary);
  const bull = cues.reduce((s, c) => s + Math.max(0, c.weight), 0);
  const bear = cues.reduce((s, c) => s + Math.max(0, -c.weight), 0);
  const { sentiment, confidence } = classifyEvidence(bull, bear);
  return { sentiment, confidence, bull, bear, cues, factors: [...new Set(cues.map((c) => c.rule.factor))], explanation: explain(sentiment, cues, topicLabels) };
}

export interface SentimentOverview {
  sentiment: GoldSentiment;
  confidence: number | null;
  /** Items with at least one directional cue. */
  directionalCount: number;
  total: number;
  counts: Record<GoldSentiment, number>;
  /** Recency-weighted bull/bear evidence per directional headline. */
  bull: number;
  bear: number;
  explanation: string;
}

export const OVERVIEW_RULES = { minDirectional: 3, halfLifeMs: 6 * 3_600_000, fullSampleSize: 8 };

/**
 * Aggregate readings: recency-weighted (6 h half-life) mean bull/bear evidence, classified with the
 * same thresholds. Confidence is further scaled by min(1, directional items / 8). Fewer than three
 * directional headlines → insufficient evidence.
 */
export function sentimentOverview(items: { publishedAt: number; reading: SentimentReading }[], nowMs: number): SentimentOverview {
  const counts: Record<GoldSentiment, number> = { bullish: 0, bearish: 0, neutral: 0, mixed: 0, insufficient: 0 };
  for (const it of items) counts[it.reading.sentiment]++;
  const directional = items.filter((i) => i.reading.sentiment !== "insufficient");
  const base = { total: items.length, counts, directionalCount: directional.length };
  if (directional.length < OVERVIEW_RULES.minDirectional) {
    return {
      ...base,
      sentiment: "insufficient",
      confidence: null,
      bull: 0,
      bear: 0,
      explanation: `Only ${directional.length} headline${directional.length === 1 ? "" : "s"} with directional gold language — at least ${OVERVIEW_RULES.minDirectional} are needed.`,
    };
  }
  let w = 0;
  let bull = 0;
  let bear = 0;
  for (const it of directional) {
    const weight = Math.pow(0.5, Math.max(0, nowMs - it.publishedAt) / OVERVIEW_RULES.halfLifeMs);
    w += weight;
    bull += weight * it.reading.bull;
    bear += weight * it.reading.bear;
  }
  bull /= w;
  bear /= w;
  const c = classifyEvidence(bull, bear);
  const sample = Math.min(1, directional.length / OVERVIEW_RULES.fullSampleSize);
  const confidence = c.confidence === null ? null : Math.round(c.confidence * sample);
  return {
    ...base,
    sentiment: c.sentiment,
    confidence,
    bull,
    bear,
    explanation: `${counts.bullish} bullish, ${counts.bearish} bearish, ${counts.mixed} mixed and ${counts.neutral} neutral readings across ${directional.length} directional headlines (recent ones weigh more).`,
  };
}
