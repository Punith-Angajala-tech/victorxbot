/** GmailSenderService — server-only. Sends through the connected Gmail account via the connector gateway. */
import { buildMimeMessage, toBase64Url } from "./mime";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/google_mail/gmail/v1";
export const SENDER_NAME = "VICTOR-X";

export class GmailSendError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
  }
}

function credentials(): { lovableKey: string; gmailKey: string } {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const gmailKey = process.env["GOOGLE_MAIL_API_KEY"];
  if (!lovableKey || !gmailKey) throw new GmailSendError("The Gmail sender is not connected.", 0, false);
  return { lovableKey, gmailKey };
}

function headers(): HeadersInit {
  const { lovableKey, gmailKey } = credentials();
  return { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": gmailKey, "Content-Type": "application/json" };
}

/** Removes anything that could look like a credential from provider error text. */
export function safeProviderError(status: number, body: string): string {
  let message = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message ?? body;
  } catch {
    // keep raw text
  }
  return `Gmail ${status}: ${message.replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]").slice(0, 300)}`;
}

let cachedSender: { address: string; at: number } | null = null;

export async function getSenderAddress(): Promise<string> {
  if (cachedSender && Date.now() - cachedSender.at < 10 * 60_000) return cachedSender.address;
  const response = await fetch(`${GATEWAY_URL}/users/me/profile`, { headers: headers() });
  const text = await response.text();
  if (!response.ok) throw new GmailSendError(safeProviderError(response.status, text), response.status, response.status >= 500 || response.status === 429);
  const address = (JSON.parse(text) as { emailAddress?: string }).emailAddress;
  if (!address) throw new GmailSendError("The Gmail sender address is unavailable.", 502, true);
  cachedSender = { address, at: Date.now() };
  return address;
}

export interface SendInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  eventId: string;
}

/** Sends one message. Resolves only when Gmail confirms submission (returns the Gmail message id). */
export async function sendGmail(input: SendInput): Promise<string> {
  const address = await getSenderAddress();
  const raw = toBase64Url(
    buildMimeMessage({ from: { name: SENDER_NAME, address }, to: input.to, subject: input.subject, html: input.html, text: input.text, messageId: input.eventId }),
  );
  const response = await fetch(`${GATEWAY_URL}/users/me/messages/send`, { method: "POST", headers: headers(), body: JSON.stringify({ raw }) });
  const text = await response.text();
  if (!response.ok) {
    console.error(`Gmail send failed [${response.status}]`);
    throw new GmailSendError(safeProviderError(response.status, text), response.status, response.status >= 500 || response.status === 429);
  }
  const id = (JSON.parse(text) as { id?: string }).id;
  if (!id) throw new GmailSendError("Gmail did not confirm the message id.", 502, true);
  return id;
}

export async function verifyGmailSender(): Promise<{ connected: boolean; address: string | null; error: string | null }> {
  try {
    return { connected: true, address: await getSenderAddress(), error: null };
  } catch (cause) {
    return { connected: false, address: null, error: cause instanceof Error ? cause.message : "Gmail sender check failed." };
  }
}
