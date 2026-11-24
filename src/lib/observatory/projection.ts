/** ProjectionEvidenceService (pure): gates any projection behind a validated, active research model. */
import type { ResearchEvidence } from "@/lib/quant/integration";

export type ProjectionEvidence =
  | { status: "INSUFFICIENT"; reason: string }
  | {
      status: "RESEARCH_ESTIMATE";
      model: string;
      version: number;
      horizon: string;
      direction: "BULLISH" | "BEARISH" | "NEUTRAL" | null;
      probabilityUp: number | null;
      at: number;
      evaluationPeriod: [number, number] | null;
      note: string;
    };

export function projectionEvidence(evidence: ResearchEvidence | null, testPeriod: [number, number] | null): ProjectionEvidence {
  if (!evidence) return { status: "INSUFFICIENT", reason: "No active, validated, checksum-verified research model is registered in this browser." };
  if (evidence.status !== "provided") return { status: "INSUFFICIENT", reason: evidence.reason };
  return {
    status: "RESEARCH_ESTIMATE",
    model: evidence.label,
    version: evidence.version,
    horizon: evidence.timeframe,
    direction: evidence.direction,
    probabilityUp: evidence.probabilityUp,
    at: evidence.at,
    evaluationPeriod: testPeriod,
    note: "Model-generated research estimate. Supplementary only — it never changes signal decisions and is not a price forecast.",
  };
}
