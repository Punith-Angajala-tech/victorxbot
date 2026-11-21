import { TimestampNormalizer } from "../services/TimestampNormalizer";
import type { Tick } from "../types";
import type { ProviderSink, TickProvider } from "./types";

/**
 * cTrader Open API adapter (JSON over WebSocket, port 5036). Market data only —
 * no trading payloads are implemented.
 *
 * The client secret and access token must never reach the browser, so this class is
 * meant to run in a server-side relay that holds the credentials. It is transport-
 * agnostic: pass any WebSocket-like factory.
 */

export const CTRADER_ENDPOINTS = {
  live: "wss://live.ctraderapi.com:5036",
  demo: "wss://demo.ctraderapi.com:5036",
} as const;

export const PAYLOAD = {
  ERROR_RES: 50,
  HEARTBEAT: 51,
  APP_AUTH_REQ: 2100,
  APP_AUTH_RES: 2101,
  ACCOUNT_AUTH_REQ: 2102,
  ACCOUNT_AUTH_RES: 2103,
  SUBSCRIBE_SPOTS_REQ: 2127,
  SUBSCRIBE_SPOTS_RES: 2128,
  SPOT_EVENT: 2131,
  OA_ERROR_RES: 2142,
} as const;

/** Spot prices arrive as integers in 1/100000 of the quote currency. */
export const CTRADER_PRICE_SCALE = 100_000;
export const CTRADER_ENV_VARS = [
  "CTRADER_CLIENT_ID",
  "CTRADER_CLIENT_SECRET",
  "CTRADER_ACCESS_TOKEN",
  "CTRADER_ACCOUNT_ID",
  "CTRADER_XAUUSD_SYMBOL_ID",
] as const;

export interface CTraderCredentials {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  accountId: number;
  symbolId: number;
  environment: keyof typeof CTRADER_ENDPOINTS;
}

export interface JsonSocket {
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface CTraderMessage {
  payloadType: number;
  clientMsgId?: string;
  payload?: Record<string, unknown>;
}

/**
 * Normalize a ProtoOASpotEvent. cTrader omits bid or ask when unchanged, so the last
 * known side is carried forward; without any prior quote an incomplete event is dropped.
 */
export function parseSpotEvent(
  msg: CTraderMessage,
  symbolId: number,
  previous: Tick | null,
  receivedAt: number,
): Tick | null {
  if (msg.payloadType !== PAYLOAD.SPOT_EVENT || !msg.payload) return null;
  const p = msg.payload;
  if (Number(p["symbolId"]) !== symbolId) return null;
  const bidRaw = p["bid"];
  const askRaw = p["ask"];
  const bid = bidRaw !== undefined ? Number(bidRaw) / CTRADER_PRICE_SCALE : previous?.bid;
  const ask = askRaw !== undefined ? Number(askRaw) / CTRADER_PRICE_SCALE : previous?.ask;
  if (bid === undefined || ask === undefined) return null;
  const ts = p["timestamp"] !== undefined ? TimestampNormalizer.toUtcMs(Number(p["timestamp"]), "ms") : null;
  return { time: ts ?? receivedAt, bid, ask };
}

export class CTraderProvider implements TickProvider {
  readonly info = { id: "ctrader", name: "cTrader Open API", provenance: "live" as const };
  private socket: JsonSocket | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private last: Tick | null = null;
  private msgId = 0;

  constructor(
    private creds: CTraderCredentials,
    private socketFactory: (url: string) => JsonSocket,
    private now: () => number = () => Date.now(),
    private heartbeatMs = 10_000,
  ) {}

  connect(sink: ProviderSink): Promise<void> {
    this.disconnect();
    return new Promise((resolve, reject) => {
      let ready = false;
      const ws = this.socketFactory(CTRADER_ENDPOINTS[this.creds.environment]);
      this.socket = ws;
      const send = (payloadType: number, payload: Record<string, unknown>) =>
        ws.send(JSON.stringify({ clientMsgId: `vx-${++this.msgId}`, payloadType, payload }));

      ws.onopen = () => send(PAYLOAD.APP_AUTH_REQ, { clientId: this.creds.clientId, clientSecret: this.creds.clientSecret });
      ws.onerror = () => {
        if (!ready) reject(new Error("cTrader socket error"));
      };
      ws.onclose = (ev) => {
        this.stopHeartbeat();
        if (!ready) reject(new Error(ev.reason || "cTrader connection closed during handshake"));
        else sink.onDisconnect(ev.reason || "cTrader connection closed");
      };
      ws.onmessage = (ev) => {
        let msg: CTraderMessage;
        try {
          msg = JSON.parse(String(ev.data)) as CTraderMessage;
        } catch {
          return;
        }
        switch (msg.payloadType) {
          case PAYLOAD.APP_AUTH_RES:
            send(PAYLOAD.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: this.creds.accountId, accessToken: this.creds.accessToken });
            break;
          case PAYLOAD.ACCOUNT_AUTH_RES:
            send(PAYLOAD.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.creds.accountId, symbolId: [this.creds.symbolId] });
            break;
          case PAYLOAD.SUBSCRIBE_SPOTS_RES:
            ready = true;
            this.startHeartbeat(() => send(PAYLOAD.HEARTBEAT, {}));
            resolve();
            break;
          case PAYLOAD.ERROR_RES:
          case PAYLOAD.OA_ERROR_RES: {
            // Never echo credentials; only the provider's error code/description.
            const code = String(msg.payload?.["errorCode"] ?? "UNKNOWN");
            const err = new Error(`cTrader error ${code}`);
            if (!ready) reject(err);
            else sink.onDisconnect(err.message);
            break;
          }
          case PAYLOAD.SPOT_EVENT: {
            const receivedAt = this.now();
            const tick = parseSpotEvent(msg, this.creds.symbolId, this.last, receivedAt);
            if (tick) {
              this.last = tick;
              sink.onTicks([tick], receivedAt);
            }
            break;
          }
        }
      };
    });
  }

  disconnect() {
    this.stopHeartbeat();
    if (this.socket) {
      const s = this.socket;
      this.socket = null;
      s.onclose = null;
      s.onmessage = null;
      s.onerror = null;
      s.close();
    }
  }

  private startHeartbeat(fn: () => void) {
    this.stopHeartbeat();
    this.heartbeat = setInterval(fn, this.heartbeatMs);
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}
