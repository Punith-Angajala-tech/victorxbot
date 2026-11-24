import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isSenderAccount } from "./admin";
import { EMAIL_TEMPLATE_LABELS, EMAIL_TEMPLATE_VERSIONS, previewParams, renderEmail, type EmailTemplateKey } from "./templates";

const templateKeys = Object.keys(EMAIL_TEMPLATE_VERSIONS) as [EmailTemplateKey, ...EmailTemplateKey[]];

const preferencesSchema = z.object({
  walletUpdates: z.boolean(),
  settingsUpdates: z.boolean(),
  outcomeConfirmations: z.boolean(),
  walletActivity: z.boolean(),
  exportNotifications: z.boolean(),
});
export type EmailPreferences = z.infer<typeof preferencesSchema>;

const DEFAULT_PREFERENCES: EmailPreferences = {
  walletUpdates: true,
  settingsUpdates: true,
  outcomeConfirmations: true,
  walletActivity: false,
  exportNotifications: true,
};

export const getEmailPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EmailPreferences> => {
    const { data, error } = await context.supabase.from("email_notification_preferences").select("*").eq("user_id", context.userId).maybeSingle();
    if (error) throw new Error("Email preferences could not be loaded.");
    if (!data) return DEFAULT_PREFERENCES;
    return {
      walletUpdates: data.wallet_updates,
      settingsUpdates: data.settings_updates,
      outcomeConfirmations: data.outcome_confirmations,
      walletActivity: data.wallet_activity,
      exportNotifications: data.export_notifications,
    };
  });

export const saveEmailPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => preferencesSchema.parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("email_notification_preferences").upsert({
      user_id: context.userId,
      wallet_updates: data.walletUpdates,
      settings_updates: data.settingsUpdates,
      outcome_confirmations: data.outcomeConfirmations,
      wallet_activity: data.walletActivity,
      export_notifications: data.exportNotifications,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error("Email preferences could not be saved.");
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    let delivery: string = "SKIPPED";
    if (email) {
      const { sendAutomatedEmail, istTimestamp } = await import("./automation.server");
      const on = (value: boolean) => (value ? "On" : "Off");
      const result = await sendAutomatedEmail({
        eventType: "account.settings_changed",
        template: "settings_update",
        to: email,
        userId: context.userId,
        idempotencyKey: `prefs:${context.userId}:${Date.now()}`,
        preference: "settings_updates",
        params: {
          message: "Your email notification preferences were changed.",
          occurredAtIst: istTimestamp(),
          detailRows: [
            ["Wallet updates", on(data.walletUpdates)],
            ["Settings updates", on(data.settingsUpdates)],
            ["Outcome confirmations", on(data.outcomeConfirmations)],
            ["Wallet activity", on(data.walletActivity)],
            ["Export notifications", on(data.exportNotifications)],
          ],
        },
      });
      delivery = result.status;
    }
    return { saved: true, delivery };
  });

export const listMyEmailDeliveries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("email_outbox")
      .select("id, event_id, event_type, template_key, template_version, subject, status, attempts, last_error, queued_at, sent_at, failed_at")
      .eq("user_id", context.userId)
      .order("queued_at", { ascending: false })
      .limit(25);
    if (error) throw new Error("Email activity could not be loaded.");
    return data ?? [];
  });

async function senderMatches(email: string | null): Promise<{ isSender: boolean; address: string | null; connected: boolean; error: string | null }> {
  const { verifyGmailSender } = await import("./gmail.server");
  const sender = await verifyGmailSender();
  return { isSender: isSenderAccount(email, sender.address), address: sender.address, connected: sender.connected, error: sender.error };
}

/** Admin = only the account whose email is the connected Gmail sender address; a stored role alone never grants access. */
async function resolveAdmin(context: { supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }> }; userId: string; claims: Record<string, unknown> }) {
  const email = typeof context.claims["email"] === "string" ? (context.claims["email"] as string) : null;
  const sender = await senderMatches(email);
  if (!sender.isSender) return { isAdmin: false, sender };
  const { data: hasRole } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!hasRole) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("user_roles").upsert({ user_id: context.userId, role: "admin" }, { onConflict: "user_id,role" });
  }
  return { isAdmin: true, sender };
}

export const getEmailCenterStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isAdmin, sender } = await resolveAdmin(context);
    return {
      isAdmin,
      senderConnected: sender.connected,
      senderAddress: isAdmin ? sender.address : null,
      senderError: sender.connected ? null : "The Gmail sender could not be verified.",
      templates: templateKeys.map((key) => ({ key, label: EMAIL_TEMPLATE_LABELS[key], version: EMAIL_TEMPLATE_VERSIONS[key] })),
    };
  });

export const previewEmailTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ template: z.enum(templateKeys) }).parse(value))
  .handler(async ({ data, context }) => {
    const { isAdmin } = await resolveAdmin(context);
    if (!isAdmin) throw new Error("Only administrators can preview templates.");
    const rendered = renderEmail(data.template, previewParams(data.template));
    return { subject: rendered.subject, html: rendered.html, text: rendered.text, version: rendered.version };
  });

export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ template: z.enum(templateKeys) }).parse(value))
  .handler(async ({ data, context }) => {
    const { isAdmin } = await resolveAdmin(context);
    if (!isAdmin) throw new Error("Only administrators can send test emails.");
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    if (!email) throw new Error("Your account has no email address.");
    const { sendAutomatedEmail } = await import("./automation.server");
    const params = previewParams(data.template);
    const { code, ...stored } = params;
    const result = await sendAutomatedEmail({
      eventType: "admin.test_email",
      template: data.template,
      to: email,
      userId: context.userId,
      idempotencyKey: `test:${context.userId}:${data.template}:${Date.now()}`,
      params: stored,
      ...(code ? { secretParams: { code } } : {}),
    });
    return { status: result.status, error: result.status === "FAILED" ? result.error : null };
  });

export const retryFailedEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isAdmin } = await resolveAdmin(context);
    if (!isAdmin) throw new Error("Only administrators can retry the email queue.");
    const { retryDueEmails } = await import("./automation.server");
    const results = await retryDueEmails(20);
    return { attempted: results.length, sent: results.filter((r) => r.status === "SENT").length, failed: results.filter((r) => r.status === "FAILED").length };
  });

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const exportSignalHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    const exportId = crypto.randomUUID();
    const { sendAutomatedEmail, istTimestamp } = await import("./automation.server");
    const notify = (template: "export_requested" | "export_completed" | "export_failed", rows: Array<[string, string]>, message?: string) =>
      email
        ? sendAutomatedEmail({
            eventType: template === "export_requested" ? "export.requested" : template === "export_completed" ? "export.completed" : "export.failed",
            template,
            to: email,
            userId: context.userId,
            idempotencyKey: `${template}:${exportId}`,
            preference: "export_notifications",
            params: { occurredAtIst: istTimestamp(), detailRows: [["Export reference", exportId.slice(0, 8)], ...rows], ...(message ? { message } : {}) },
          })
        : Promise.resolve({ status: "SKIPPED" as const });
    const requested = await notify("export_requested", []);
    const [signals, outcomes, actions] = await Promise.all([
      context.supabase.from("signal_records").select("id, analysis_at, instrument, data_instrument, direction, current_status, reference_price, invalidation_level, targets, analytical_score, validation_status, provenance").eq("user_id", context.userId).order("analysis_at", { ascending: false }).limit(5000),
      context.supabase.from("signal_outcomes").select("signal_id, outcome, simulated_pnl, outcome_at").eq("user_id", context.userId).limit(5000),
      context.supabase.from("user_signal_actions").select("signal_id, action, selected_at").eq("user_id", context.userId).limit(5000),
    ]);
    if (signals.error || outcomes.error || actions.error) {
      const failed = await notify("export_failed", [], "Your signal history could not be read. Please try again.");
      return { ok: false as const, csv: null, rows: 0, requestedEmail: requested.status, finalEmail: failed.status, error: "Signal history could not be exported." };
    }
    const outcomeById = new Map((outcomes.data ?? []).map((row) => [row.signal_id, row]));
    const actionById = new Map((actions.data ?? []).map((row) => [row.signal_id, row]));
    const header = ["signal_id", "analysis_at_utc", "instrument", "data_instrument", "direction", "status", "reference_price", "invalidation_level", "targets", "analytical_score", "validation_status", "provenance", "user_action", "action_at_utc", "outcome", "simulated_pnl", "outcome_at_utc"];
    const lines = (signals.data ?? []).map((row) => {
      const outcome = outcomeById.get(row.id);
      const action = actionById.get(row.id);
      return [row.id, row.analysis_at, row.instrument, row.data_instrument, row.direction, row.current_status, row.reference_price, row.invalidation_level, row.targets, row.analytical_score, row.validation_status, row.provenance, action?.action, action?.selected_at, outcome?.outcome, outcome?.simulated_pnl, outcome?.outcome_at].map(csvCell).join(",");
    });
    const csv = [header.join(","), ...lines].join("\n");
    const completed = await notify("export_completed", [["Signals exported", String(lines.length)]]);
    return { ok: true as const, csv, rows: lines.length, requestedEmail: requested.status, finalEmail: completed.status, error: null };
  });
