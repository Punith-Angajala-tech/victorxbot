import type { EconomicIntel } from "@/hooks/use-economic-intel";
import type { MarketFeedState } from "@/hooks/use-market-feed";
import type { MarketAnalysis } from "@/lib/engine/SignalGenerationOrchestrator";
import { TIMEFRAMES } from "@/lib/engine/types";
import type { ResearchEvidence } from "@/lib/quant/integration";
import type { ValidationReport } from "@/lib/validation/types";

export interface NatashaSignalSummary {
  direction: "LONG" | "SHORT" | "NO TRADE";
  lifecycleStatus: string;
  instrument: string;
  dataInstrument: string;
  analyzedAtUtc: string;
  referencePrice: number | null;
  provenance: string | null;
  validationStatus: string;
}

export interface NatashaSchedulerSummary {
  enabled: boolean;
  status: string;
  reason: string | null;
  nextRunAtMs: number | null;
  realtimeState: string;
}

export interface NatashaContextInput {
  nowMs: number | null;
  feed: MarketFeedState | null;
  analysis: MarketAnalysis | null;
  intelligence: EconomicIntel | null;
  research: ResearchEvidence | null;
  signals?: readonly NatashaSignalSummary[];
  signalHistoryReady?: boolean;
  scheduler?: NatashaSchedulerSummary | null;
  validationReports?: readonly ValidationReport[] | null;
}

function safeText(value: string | null | undefined, limit = 220): string | null {
  if (!value) return null;
  const compact = value
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return compact ? compact.slice(0, limit) : null;
}

function finiteNumber(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
}

function utcFromMs(value: number | null | undefined): string | null {
  const ms = finiteNumber(value);
  return ms === null ? null : new Date(ms).toISOString();
}

function utcFromSeconds(value: number | null | undefined): string | null {
  const seconds = finiteNumber(value);
  return seconds === null ? null : new Date(seconds * 1000).toISOString();
}

function statusForSource(input: {
  pending: boolean;
  hasData: boolean;
  error: string | null;
  freshness?: string | undefined;
}): "loading" | "available" | "stale" | "unavailable" {
  if (input.freshness === "stale") return "stale";
  if (input.pending && !input.hasData) return "loading";
  if (input.hasData) return "available";
  return input.error ? "unavailable" : "unavailable";
}

function eventSummary(event: NonNullable<NonNullable<EconomicIntel["calendar"]["views"]>[number]>) {
  return {
    name: safeText(event.name, 120),
    currency: safeText(event.currency, 12),
    impact: event.impact,
    status: event.status,
    timeUtc: utcFromMs(event.time),
    minutesFromNow: Number.isFinite(event.msTo) ? Math.round(event.msTo / 60_000) : null,
    actual: safeText(event.actual, 24),
    forecast: safeText(event.forecast, 24),
    previous: safeText(event.previous, 24),
  };
}

export function buildNatashaContext(input: NatashaContextInput) {
  const { feed, analysis, intelligence, research } = input;
  const feedStatus =
    !feed || !analysis
      ? "unavailable"
      : !feed.connected || !analysis.data.feed.connected
        ? "disconnected"
        : !analysis.data.feed.fresh
          ? "stale"
          : "fresh";
  const lastTick = feed?.lastTick ?? null;
  const marketData = {
    status: feedStatus,
    instrument: safeText(feed?.instrument, 40),
    source: safeText(feed?.source, 80),
    provenance: feed?.provenance ?? null,
    connected: feed?.connected ?? false,
    lastUpdateUtc: utcFromMs(feed?.lastUpdateMs),
    ageMs:
      input.nowMs !== null && feed?.lastUpdateMs !== null && feed?.lastUpdateMs !== undefined
        ? Math.max(0, input.nowMs - feed.lastUpdateMs)
        : null,
    quote: {
      bid: analysis?.data.feed.spreadValid ? finiteNumber(lastTick?.bid) : null,
      ask: analysis?.data.feed.spreadValid ? finiteNumber(lastTick?.ask) : null,
      validatedReference: finiteNumber(analysis?.reference),
      timeUtc: utcFromMs(lastTick?.time),
    },
    qualityScore: finiteNumber(analysis?.data.qualityScore),
    criticalIssues: (analysis?.data.critical ?? []).slice(0, 8).map((item) => safeText(item, 160)),
    warnings: (analysis?.data.warnings ?? []).slice(0, 8).map((item) => safeText(item, 160)),
    completedBars: analysis
      ? TIMEFRAMES.map((timeframe) => {
          const row = analysis.data.timeframes[timeframe];
          const last = row.candles.at(-1);
          return {
            timeframe,
            status: row.status,
            count: row.candles.length,
            lastCloseUtc: last
              ? utcFromSeconds(
                  last.time +
                    { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400 }[timeframe],
                )
              : null,
            lastClose: finiteNumber(last?.close),
            lagMs: finiteNumber(row.lagMs),
            synchronized: row.synchronized,
            issues: row.issues.slice(0, 3).map((item) => safeText(item, 120)),
          };
        })
      : [],
  };

  const analysisContext = analysis
    ? {
        regime: {
          label: analysis.regime.regime,
          trend: analysis.regime.trendDirection,
          volatility: analysis.regime.volatility,
          timeframe: analysis.regime.timeframe,
          sufficient: analysis.regime.sufficient,
          reason: safeText(analysis.regime.reason, 220),
        },
        structure: TIMEFRAMES.map((timeframe) => {
          const row = analysis.structure[timeframe];
          return {
            timeframe,
            available: row.available,
            trend: row.trend,
            labelTrend: row.labelTrend,
            lastEvent: row.lastEvent
              ? {
                  type: row.lastEvent.type,
                  direction: row.lastEvent.direction,
                  price: finiteNumber(row.lastEvent.price),
                  timeUtc: utcFromSeconds(row.lastEvent.time),
                }
              : null,
            reason: safeText(row.reason, 160),
          };
        }),
        indicators: analysis.indicators.readings.slice(0, 32).map((reading) => ({
          name: reading.name,
          timeframe: reading.timeframe,
          value: reading.valid ? finiteNumber(reading.value) : null,
          valid: reading.valid,
          vote: reading.vote,
          interpretation: safeText(reading.interpretation, 160),
          reason: safeText(reading.reason, 140),
          completedBarUtc: utcFromSeconds(reading.time),
        })),
        layers: analysis.layers.map((layer) => ({
          id: layer.id,
          name: layer.name,
          status: layer.status,
          direction: layer.direction,
          strength: finiteNumber(layer.strength),
          dataQuality: finiteNumber(layer.dataQuality),
          summary: safeText(layer.summary, 200),
          statusReason: safeText(layer.statusReason, 160),
          supporting: layer.supporting.slice(0, 3).map((row) => ({
            label: safeText(row.label, 100),
            vote: row.vote,
            detail: safeText(row.detail, 160),
          })),
          conflicting: layer.conflicting.slice(0, 3).map((row) => ({
            label: safeText(row.label, 100),
            vote: row.vote,
            detail: safeText(row.detail, 160),
          })),
        })),
        confluence: {
          bullishScore: finiteNumber(analysis.confluence.bullishScore),
          bearishScore: finiteNumber(analysis.confluence.bearishScore),
          netScore: finiteNumber(analysis.confluence.netScore),
          dominant: analysis.confluence.dominant,
          validLayers: analysis.confluence.validLayers,
          agreeing: analysis.confluence.agreeing,
          conflicts: analysis.confluence.conflicts.slice(0, 6).map((item) => safeText(item, 160)),
          interpretation: "Directional evidence scores, not calibrated probabilities.",
        },
      }
    : null;

  const calendarEvents = intelligence?.calendar.views ?? null;
  const closestEvents = calendarEvents
    ? [...calendarEvents]
        .sort((a, b) => Math.abs(a.msTo) - Math.abs(b.msTo))
        .slice(0, 8)
        .map(eventSummary)
    : [];
  const newsItems = intelligence?.news.pipeline?.items ?? [];
  const recentNews = [...newsItems]
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, 6)
    .map((item) => ({
      headline: safeText(item.headline, 180),
      summary: safeText(item.summary, 220),
      source: safeText(item.source, 80),
      publishedAtUtc: utcFromMs(item.publishedAt),
      topics: item.topics.slice(0, 5),
      sentiment: item.reading.sentiment,
      provenance: item.provenance,
    }));

  const latestValidation = input.validationReports?.[0] ?? null;
  const validation = latestValidation
    ? {
        storage: "browser",
        status: latestValidation.status,
        qualityStatus: latestValidation.qualityStatus,
        instrument: latestValidation.instrument,
        dataInstrument: latestValidation.dataInstrument,
        createdAtUtc: safeText(latestValidation.createdAtUtc, 40),
        passedChecks: latestValidation.checks.filter((check) => check.status === "PASS").length,
        warningChecks: latestValidation.checks.filter((check) => check.status === "WARNING").length,
        failedChecks: latestValidation.checks.filter((check) => check.status === "FAIL").length,
        sampleAdequacy: latestValidation.sampleAdequacy.status,
        calibration: latestValidation.calibration.status,
        calibrationReason: safeText(latestValidation.calibration.reason, 180),
        historicalOutcomeCount: latestValidation.historicalOutcomeCount,
      }
    : {
        storage: "browser",
        status: input.validationReports === null ? "not_loaded" : "no_report_loaded",
        qualityStatus: null,
        instrument: null,
        dataInstrument: null,
        createdAtUtc: null,
        passedChecks: null,
        warningChecks: null,
        failedChecks: null,
        sampleAdequacy: "unavailable",
        calibration: "unavailable",
        calibrationReason: "No validation report is currently available in this browser context.",
        historicalOutcomeCount: null,
      };

  const signalHistory = {
    status: input.signalHistoryReady ? "loaded" : "not_loaded",
    latest: (input.signals ?? []).slice(0, 5).map((signal) => ({
      direction: signal.direction,
      lifecycleStatus: safeText(signal.lifecycleStatus, 60),
      instrument: safeText(signal.instrument, 40),
      dataInstrument: safeText(signal.dataInstrument, 40),
      analyzedAtUtc: safeText(signal.analyzedAtUtc, 40),
      referencePrice: finiteNumber(signal.referencePrice),
      provenance: safeText(signal.provenance, 30),
      validationStatus: safeText(signal.validationStatus, 60),
    })),
  };

  const sourceStatus = (
    pending: boolean,
    hasData: boolean,
    error: string | null,
    freshness?: string,
  ) => statusForSource({ pending, hasData, error, freshness });

  return {
    capturedAtUtc: utcFromMs(input.nowMs),
    marketData,
    analysis: analysisContext,
    economics: {
      eventRisk: intelligence?.risk
        ? {
            level: intelligence.risk.level,
            reasons: intelligence.risk.reasons.slice(0, 6).map((item) => safeText(item, 180)),
            notes: intelligence.risk.notes.slice(0, 4).map((item) => safeText(item, 180)),
            nextHighImpact: intelligence.risk.nextHigh
              ? eventSummary(intelligence.risk.nextHigh)
              : null,
          }
        : null,
      calendar: {
        status: sourceStatus(
          Boolean(intelligence?.calendar.pending),
          Boolean(intelligence?.calendar.data),
          intelligence?.calendar.error ?? null,
          intelligence?.calendar.freshness,
        ),
        source: safeText(intelligence?.calendar.data?.source, 100),
        freshness: intelligence?.calendar.freshness ?? "unavailable",
        retrievedAtUtc: utcFromMs(intelligence?.calendar.data?.dataAt),
        hasActuals: intelligence?.calendar.data?.hasActuals ?? null,
        events: closestEvents,
      },
      news: {
        status: sourceStatus(
          Boolean(intelligence?.news.pending),
          Boolean(intelligence?.news.pipeline),
          intelligence?.news.error ?? null,
          intelligence?.news.freshness,
        ),
        freshness: intelligence?.news.freshness ?? "unavailable",
        configured: intelligence?.news.data?.configured ?? false,
        retrievedAtUtc: utcFromMs(intelligence?.news.data?.dataAt),
        items: recentNews,
        sentiment: intelligence?.sentiment
          ? {
              label: intelligence.sentiment.sentiment,
              heuristicConfidence: finiteNumber(intelligence.sentiment.confidence),
              directionalHeadlines: intelligence.sentiment.directionalCount,
              headlineCount: intelligence.sentiment.total,
              explanation: safeText(intelligence.sentiment.explanation, 220),
              note: "Heuristic headline sentiment; confidence is not a price-move probability.",
            }
          : null,
      },
      macro: intelligence?.macro
        ? {
            lean: intelligence.macro.lean,
            environment: safeText(intelligence.macro.environment, 220),
            factors: intelligence.macro.factors.slice(0, 8).map((factor) => ({
              name: safeText(factor.name, 80),
              reading: safeText(factor.reading, 180),
              implication: safeText(factor.implication, 180),
              source: safeText(factor.source, 100),
              asOfUtc: utcFromMs(typeof factor.asOf === "number" ? factor.asOf : null),
              tilt: factor.tilt,
            })),
            sources: intelligence.macro.sources.slice(0, 8).map((source) => ({
              name: safeText(source.name, 80),
              tier: safeText(source.tier, 80),
              freshness: source.freshness,
              asOfUtc: utcFromMs(source.asOf),
            })),
          }
        : null,
    },
    research: research
      ? {
          status: research.status,
          model: safeText(research.label, 80),
          timeframe: research.timeframe,
          direction: research.direction,
          reason: safeText(research.reason, 180),
          influencesDecision: false as const,
          calibration: "Not established by this model output.",
        }
      : {
          status: "unavailable",
          reason: "No active research evidence is available in this dashboard context.",
          influencesDecision: false as const,
        },
    validation,
    signalHistory,
    scheduler: input.scheduler
      ? {
          enabled: input.scheduler.enabled,
          status: safeText(input.scheduler.status, 60),
          reason: safeText(input.scheduler.reason, 180),
          nextRunAtUtc: utcFromMs(input.scheduler.nextRunAtMs),
          realtimeState: safeText(input.scheduler.realtimeState, 30),
        }
      : null,
    limitations: [
      "The data instrument may be PAXG/USDT, a gold-backed token proxy, and is not spot XAUUSD.",
      "Only completed, validated bars are used for the displayed analysis; missing or stale inputs remain unavailable.",
      "Research evidence is supplementary and does not alter signal decisions; calibration and performance are unavailable unless a report explicitly says otherwise.",
      "VICTOR-X provides analytical research only and does not place orders.",
    ],
  };
}
