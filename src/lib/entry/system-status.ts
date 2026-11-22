export type StartupState = "checking" | "ready" | "degraded" | "unavailable" | "unverified";

export interface StartupCheck {
  id: "core" | "market" | "economics" | "analysis" | "validation" | "natasha";
  label: string;
  state: StartupState;
  detail: string;
}

export interface StartupStatusInput {
  coreReady: boolean;
  feedState: "pending" | "connected-live" | "connected-simulated" | "stale" | "disconnected";
  economicState: "pending" | "ready" | "degraded" | "unavailable";
  analysisState: "pending" | "ready" | "insufficient-data";
  validationState: "pending" | "ready" | "degraded";
  natashaVerified: boolean;
}

export function buildStartupChecks(input: StartupStatusInput): StartupCheck[] {
  const feed: StartupCheck =
    input.feedState === "connected-live"
      ? {
          id: "market",
          label: "Market data",
          state: "ready",
          detail: "Live Binance PAXG/USDT connected — gold-token proxy, not spot XAUUSD.",
        }
      : input.feedState === "connected-simulated"
        ? {
            id: "market",
            label: "Market data",
            state: "degraded",
            detail: "Simulator active; no live market quote is being reported.",
          }
        : input.feedState === "stale"
          ? {
              id: "market",
              label: "Market data",
              state: "degraded",
              detail: "Feed is stale; the latest quote is not treated as current.",
            }
          : input.feedState === "disconnected"
            ? {
                id: "market",
                label: "Market data",
                state: "unavailable",
                detail: "No connected market feed.",
              }
            : {
                id: "market",
                label: "Market data",
                state: "checking",
                detail: "Waiting for the feed connection result.",
              };

  const analysis: StartupCheck =
    input.analysisState === "ready"
      ? {
          id: "analysis",
          label: "Analytical engine",
          state: "ready",
          detail: "The analysis engine evaluated the available completed bars.",
        }
      : input.analysisState === "insufficient-data"
        ? {
            id: "analysis",
            label: "Analytical engine",
            state: "degraded",
            detail: "Engine is available; completed-bar history is insufficient for analysis.",
          }
        : {
            id: "analysis",
            label: "Analytical engine",
            state: "checking",
            detail: "Waiting for completed bars and an engine result.",
          };

  const validation: StartupCheck =
    input.validationState === "ready"
      ? {
          id: "validation",
          label: "Validation system",
          state: "ready",
          detail: "The current data-quality validation completed.",
        }
      : input.validationState === "degraded"
        ? {
            id: "validation",
            label: "Validation system",
            state: "degraded",
            detail: "Validation completed and reported data-quality limitations.",
          }
        : {
            id: "validation",
            label: "Validation system",
            state: "checking",
            detail: "Waiting for a validation result.",
          };

  const economics: StartupCheck =
    input.economicState === "ready"
      ? {
          id: "economics",
          label: "Economic intelligence",
          state: "ready",
          detail: "Calendar, news, and macro provider checks returned data.",
        }
      : input.economicState === "degraded"
        ? {
            id: "economics",
            label: "Economic intelligence",
            state: "degraded",
            detail: "One or more calendar, news, or macro sources are stale or unavailable.",
          }
        : input.economicState === "unavailable"
          ? {
              id: "economics",
              label: "Economic intelligence",
              state: "unavailable",
              detail: "No calendar, news, or macro source returned data.",
            }
          : {
              id: "economics",
              label: "Economic intelligence",
              state: "checking",
              detail: "Waiting for calendar, news, and macro provider checks.",
            };

  return [
    {
      id: "core",
      label: "VICTOR-X core",
      state: input.coreReady ? "ready" : "checking",
      detail: input.coreReady
        ? "Application interface initialized."
        : "Initializing the interface.",
    },
    feed,
    economics,
    analysis,
    validation,
    {
      id: "natasha",
      label: "Natasha AI",
      state: input.natashaVerified ? "ready" : "unverified",
      detail: input.natashaVerified
        ? "A successful assistant response was received in this session."
        : "Availability is unverified until a real assistant response succeeds.",
    },
  ];
}
