import { createServerFn } from "@tanstack/react-start";
import { CTRADER_ENV_VARS } from "./ctrader";

export interface ProviderConfig {
  ctrader: { configured: boolean; missing: string[] };
  finnhub: { configured: boolean; missing: string[] };
}

/** Reports only whether server-side credentials exist — never their values. */
export const getProviderConfig = createServerFn({ method: "GET" }).handler(async (): Promise<ProviderConfig> => {
  const has = (k: string) => typeof process.env[k] === "string" && process.env[k] !== "";
  const ctraderMissing = CTRADER_ENV_VARS.filter((k) => !has(k));
  const finnhubMissing = ["FINNHUB_API_KEY"].filter((k) => !has(k));
  return {
    ctrader: { configured: ctraderMissing.length === 0, missing: ctraderMissing },
    finnhub: { configured: finnhubMissing.length === 0, missing: finnhubMissing },
  };
});
