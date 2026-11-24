/**
 * EmailAutomationService + EmailQueueService + EmailDeliveryMonitor — server-only.
 * Every email is an outbox row (unique event id + idempotency key). A row is claimed
 * atomically before sending, retried on transient Gmail errors, and only marked SENT
 * after Gmail confirms submission.
 */
import type { Json } from "@/integrations/supabase/types";
import { renderEmail, type EmailParams, type EmailTemplateKey } from "./templates";
import { GmailSendError, sendGmail } from "./gmail.server";

export type EmailEventType =
  | "registration.otp_requested"
  | "registration.completed"
  | "account_id.recovered"
  | "password_reset.otp_requested"
  | "password.changed"
  | "wallet.configuration_changed"
  | "account.settings_changed"
  | "wallet.balance_updated"
  | "signal.outcome_recorded"
  | "export.requested"
  | "export.completed"
  | "export.failed"
  | "security.event"
  | "admin.test_email";

export type PreferenceKey = "wallet_updates" | "settings_updates" | "outcome_confirmations" | "wallet_activity" | "export_notifications";

export type DeliveryStatus = "QUEUED" | "SENDING" | "SENT" | "FAILED" | "SKIPPED";

export interface DeliveryResult {
  outboxId: string | null;
  eventId: string | null;
  status: DeliveryStatus;
  error: string | null;
}

export interface EnqueueInput {
  eventType: EmailEventType;
  template: EmailTemplateKey;
  to: string;
  userId: string | null;
  idempotencyKey: string;
  params: EmailParams;
  /** Secret params (OTP code) are used for this send only and never stored. */
  secretParams?: Pick<EmailParams, "code">;
  preference?: PreferenceKey;
}

const MAX_INLINE_ATTEMPTS = 3;
const MAX_TOTAL_ATTEMPTS = 6;

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function istTimestamp(ms: number = Date.now()): string {
  return `${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(ms))} IST`;
}

async function preferenceAllows(userId: string | null, preference: PreferenceKey | undefined): Promise<boolean> {
  if (!preference || !userId) return true;
  const db = await admin();
  const { data } = await db.from("email_notification_preferences").select("*").eq("user_id", userId).maybeSingle();
  if (!data) return preference !== "wallet_activity";
  return Boolean(data[preference]);
}

async function deliver(outboxId: string, secretParams?: Pick<EmailParams, "code">): Promise<DeliveryResult> {
  const db = await admin();
  const { data: claimed } = await db.rpc("claim_email_outbox", { p_id: outboxId });
  const row = Array.isArray(claimed) ? claimed[0] : null;
  if (!row) {
    const { data: current } = await db.from("email_outbox").select("id, event_id, status, last_error").eq("id", outboxId).maybeSingle();
    return { outboxId, eventId: current?.event_id ?? null, status: (current?.status as DeliveryStatus | undefined) ?? "FAILED", error: current?.last_error ?? null };
  }
  const params = { ...((row.payload ?? {}) as EmailParams), ...(secretParams ?? {}) };
  let attempt = 0;
  let lastError = "Unknown delivery error.";
  while (attempt < MAX_INLINE_ATTEMPTS) {
    attempt += 1;
    try {
      const rendered = renderEmail(row.template_key as EmailTemplateKey, params);
      const gmailId = await sendGmail({ to: row.recipient_email, subject: rendered.subject, html: rendered.html, text: rendered.text, eventId: row.event_id });
      const now = new Date().toISOString();
      await db.from("email_outbox").update({ status: "SENT", gmail_message_id: gmailId, sent_at: now, last_error: null, next_attempt_at: null, updated_at: now, attempts: row.attempts + attempt - 1 }).eq("id", outboxId);
      return { outboxId, eventId: row.event_id, status: "SENT", error: null };
    } catch (cause) {
      lastError = cause instanceof Error ? cause.message : "Email delivery failed.";
      const retryable = cause instanceof GmailSendError ? cause.retryable : false;
      if (!retryable || attempt >= MAX_INLINE_ATTEMPTS) break;
      await sleep(400 * 3 ** (attempt - 1));
    }
  }
  const now = Date.now();
  const totalAttempts = row.attempts + attempt - 1;
  const canRetryLater = row.retryable && totalAttempts < MAX_TOTAL_ATTEMPTS;
  await db.from("email_outbox").update({
    status: "FAILED",
    last_error: lastError.slice(0, 400),
    failed_at: new Date(now).toISOString(),
    next_attempt_at: canRetryLater ? new Date(now + 5 * 60_000).toISOString() : null,
    updated_at: new Date(now).toISOString(),
    attempts: totalAttempts,
  }).eq("id", outboxId);
  return { outboxId, eventId: row.event_id, status: "FAILED", error: lastError };
}

/** Queues (idempotently) and immediately attempts delivery. Never throws for delivery problems. */
export async function sendAutomatedEmail(input: EnqueueInput): Promise<DeliveryResult> {
  try {
    if (!(await preferenceAllows(input.userId, input.preference))) {
      return { outboxId: null, eventId: null, status: "SKIPPED", error: null };
    }
    const db = await admin();
    const rendered = renderEmail(input.template, { ...input.params, ...(input.secretParams ?? {}) });
    const insert = await db
      .from("email_outbox")
      .insert({
        idempotency_key: input.idempotencyKey,
        event_type: input.eventType,
        template_key: input.template,
        template_version: rendered.version,
        user_id: input.userId,
        recipient_email: input.to.toLowerCase(),
        subject: rendered.subject,
        payload: JSON.parse(JSON.stringify(input.params)) as Json,
        retryable: !input.secretParams,
      })
      .select("id")
      .maybeSingle();
    let outboxId = insert.data?.id ?? null;
    if (!outboxId) {
      // Duplicate idempotency key: reuse the existing row (sent rows are never resent).
      const existing = await db.from("email_outbox").select("id, event_id, status, last_error").eq("idempotency_key", input.idempotencyKey).maybeSingle();
      if (!existing.data) return { outboxId: null, eventId: null, status: "FAILED", error: "The email could not be queued." };
      if (existing.data.status === "SENT" || existing.data.status === "SENDING") {
        return { outboxId: existing.data.id, eventId: existing.data.event_id, status: existing.data.status as DeliveryStatus, error: null };
      }
      outboxId = existing.data.id;
    }
    return await deliver(outboxId, input.secretParams);
  } catch (cause) {
    console.error("Email automation failed", cause instanceof Error ? cause.message : "unknown");
    return { outboxId: null, eventId: null, status: "FAILED", error: "The email could not be queued." };
  }
}

/** Retries failed, retryable rows whose backoff has elapsed. Returns per-row results. */
export async function retryDueEmails(limit = 20): Promise<DeliveryResult[]> {
  const db = await admin();
  const { data } = await db
    .from("email_outbox")
    .select("id")
    .in("status", ["FAILED", "QUEUED"])
    .eq("retryable", true)
    .lt("attempts", MAX_TOTAL_ATTEMPTS)
    .order("queued_at", { ascending: true })
    .limit(limit);
  const results: DeliveryResult[] = [];
  for (const row of data ?? []) results.push(await deliver(row.id));
  return results;
}
