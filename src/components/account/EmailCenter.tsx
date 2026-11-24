import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Mail, MailCheck, MailWarning, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  getEmailCenterStatus,
  getEmailPreferences,
  listMyEmailDeliveries,
  previewEmailTemplate,
  retryFailedEmails,
  saveEmailPreferences,
  sendTestEmail,
  type EmailPreferences,
} from "@/lib/email/email.functions";
import type { EmailTemplateKey } from "@/lib/email/templates";
import { publishEmailStatus } from "@/lib/events/activity";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const PREF_LABELS: Array<[keyof EmailPreferences, string, string]> = [
  ["walletUpdates", "Wallet configuration updates", "When your simulated account settings are saved."],
  ["outcomeConfirmations", "Outcome confirmations", "When you record or amend a signal outcome."],
  ["walletActivity", "Wallet activity", "When a recorded outcome changes your simulated balance."],
  ["settingsUpdates", "Settings updates", "When these email preferences change."],
  ["exportNotifications", "History exports", "When an export starts, completes or fails."],
];

const STATUS_STYLE: Record<string, string> = {
  SENT: "text-bull",
  FAILED: "text-destructive",
  SENDING: "text-info",
  QUEUED: "text-muted-foreground",
};

export function EmailCenter({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const getStatus = useServerFn(getEmailCenterStatus);
  const getPrefs = useServerFn(getEmailPreferences);
  const savePrefs = useServerFn(saveEmailPreferences);
  const listEmails = useServerFn(listMyEmailDeliveries);
  const status = useQuery({ queryKey: ["email-center", userId], queryFn: () => getStatus(), staleTime: 60_000 });
  const prefs = useQuery({ queryKey: ["email-prefs", userId], queryFn: () => getPrefs() });
  const emails = useQuery({ queryKey: ["email-deliveries", userId], queryFn: () => listEmails(), refetchInterval: 15_000 });
  const [saving, setSaving] = useState<keyof EmailPreferences | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);

  const toggle = async (key: keyof EmailPreferences, value: boolean) => {
    if (!prefs.data) return;
    setSaving(key);
    setPrefError(null);
    const next = { ...prefs.data, [key]: value };
    queryClient.setQueryData(["email-prefs", userId], next);
    try {
      const result = await savePrefs({ data: next });
      publishEmailStatus("prefs", result.delivery, "Settings update notification");
      void emails.refetch();
    } catch {
      queryClient.setQueryData(["email-prefs", userId], prefs.data);
      setPrefError("Preferences could not be saved.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <section aria-labelledby="email-center-title" className="space-y-6 border-t border-border pt-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="email-center-title" className="font-display text-lg font-semibold">Email notifications</h2>
          <p className="mt-1 text-sm text-muted-foreground">Sent from the VICTOR-X Gmail sender. Security, code and welcome emails are always on.</p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", status.data?.senderConnected ? "border-bull/30 text-bull" : "border-border text-muted-foreground")}>
          {status.isLoading ? <Loader2 className="size-3 animate-spin" /> : status.data?.senderConnected ? <MailCheck className="size-3" /> : <MailWarning className="size-3" />}
          {status.isLoading ? "Checking Gmail sender" : status.data?.senderConnected ? "Gmail sender verified" : "Gmail sender unavailable"}
        </span>
      </div>

      <ul className="divide-y divide-border rounded-2xl border border-border">
        {PREF_LABELS.map(([key, label, hint]) => (
          <li key={key} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <Label htmlFor={`pref-${key}`} className="text-sm">{label}</Label>
              <p className="text-xs text-muted-foreground">{hint}</p>
            </div>
            <div className="flex items-center gap-2">
              {saving === key && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
              <Switch id={`pref-${key}`} checked={prefs.data?.[key] ?? false} disabled={!prefs.data || saving !== null} onCheckedChange={(v) => void toggle(key, v)} />
            </div>
          </li>
        ))}
      </ul>
      {prefError && <p role="alert" className="text-xs text-destructive">{prefError}</p>}

      <div>
        <h3 className="text-sm font-semibold">Recent emails</h3>
        {emails.isLoading ? (
          <p className="mt-2 text-xs text-muted-foreground">Loading email activity…</p>
        ) : emails.error ? (
          <p role="alert" className="mt-2 text-xs text-destructive">Email activity is unavailable.</p>
        ) : (emails.data ?? []).length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">No emails have been sent for this account yet.</p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            <AnimatePresence initial={false}>
              {(emails.data ?? []).map((row) => (
                <motion.li key={row.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border px-3 py-2 text-xs">
                  <Mail className="size-3.5 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{row.subject}</span>
                  <span className={cn("num font-semibold", STATUS_STYLE[row.status])}>{row.status}</span>
                  <span className="num text-muted-foreground">{formatIST(Date.parse(row.sent_at ?? row.failed_at ?? row.queued_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</span>
                  {row.status === "FAILED" && row.last_error && <span className="w-full text-destructive/80">{row.last_error}</span>}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>

      {status.data?.isAdmin && <EmailAdminTools userId={userId} senderAddress={status.data.senderAddress} templates={status.data.templates} />}
    </section>
  );
}

function EmailAdminTools({ userId, senderAddress, templates }: { userId: string; senderAddress: string | null; templates: Array<{ key: EmailTemplateKey; label: string; version: number }> }) {
  const queryClient = useQueryClient();
  const previewFn = useServerFn(previewEmailTemplate);
  const testFn = useServerFn(sendTestEmail);
  const retryFn = useServerFn(retryFailedEmails);
  const [template, setTemplate] = useState<EmailTemplateKey>(templates[0]?.key ?? "welcome");
  const preview = useQuery({ queryKey: ["email-preview", template], queryFn: () => previewFn({ data: { template } }), staleTime: Infinity });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<"test" | "retry" | null>(null);

  const sendTest = async () => {
    setBusy("test");
    setNote(null);
    try {
      const result = await testFn({ data: { template } });
      publishEmailStatus(`test:${template}`, result.status, "Admin test email");
      setNote(result.status === "SENT" ? "Test email sent — Gmail confirmed submission." : `Test email ${result.status.toLowerCase()}${result.error ? `: ${result.error}` : ""}`);
      void queryClient.invalidateQueries({ queryKey: ["email-deliveries", userId] });
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Test email failed.");
    } finally {
      setBusy(null);
    }
  };

  const retry = async () => {
    setBusy("retry");
    setNote(null);
    try {
      const result = await retryFn();
      setNote(result.attempted === 0 ? "No failed emails are waiting for retry." : `Retried ${result.attempted}: ${result.sent} sent, ${result.failed} failed.`);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Retry failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Administrator · email templates</h3>
          <p className="text-xs text-muted-foreground">Sender: {senderAddress ?? "unverified"} · previews use sample data only.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void retry()} disabled={busy !== null}>
          {busy === "retry" ? <Loader2 className="animate-spin" /> : <RefreshCw />}Retry failed emails
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1 space-y-1.5">
          <Label>Template</Label>
          <Select value={template} onValueChange={(v) => setTemplate(v as EmailTemplateKey)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {templates.map((t) => <SelectItem key={t.key} value={t.key}>{t.label} · v{t.version}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => void sendTest()} disabled={busy !== null}>
          {busy === "test" ? <Loader2 className="animate-spin" /> : <Send />}Send test to me
        </Button>
      </div>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
      {preview.data ? (
        <div className="space-y-2">
          <p className="text-xs"><span className="text-muted-foreground">Subject:</span> {preview.data.subject}</p>
          <iframe title="Email preview" sandbox="" srcDoc={preview.data.html} className="h-[520px] w-full rounded-xl border border-border bg-background" />
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Plain-text version</summary>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-border p-3 font-mono text-[11px]">{preview.data.text}</pre>
          </details>
        </div>
      ) : preview.isLoading ? (
        <p className="text-xs text-muted-foreground">Rendering preview…</p>
      ) : (
        <p role="alert" className="text-xs text-destructive">Preview unavailable.</p>
      )}
    </div>
  );
}
