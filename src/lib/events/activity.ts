import { publishAppEvent } from "./bus";
import type { AppEventCategory } from "./types";

/** Publishes the Gmail delivery outcome a server function reported (never guesses SENT). */
export function publishEmailStatus(key: string, status: string | undefined, label: string): void {
  if (!status || status === "SKIPPED") return;
  const sent = status === "SENT";
  publishAppEvent({
    key: `gmail.${key}`,
    type: sent ? "gmail.email.sent" : status === "FAILED" ? "gmail.email.failed" : "gmail.email.queued",
    category: "gmail",
    source: "EmailAutomationService",
    title: sent ? "Email sent" : status === "FAILED" ? "Email failed" : "Email queued",
    description: label,
    state: sent ? "completed" : status === "FAILED" ? "failed" : "info",
  });
}

/** Wraps a real async operation with started → completed/failed events. */
export async function trackActivity<T>(
  options: { key: string; category: AppEventCategory; source: string; title: string; doneTitle: string; failTitle: string; type: string },
  run: () => Promise<T>,
): Promise<T> {
  publishAppEvent({ key: options.key, type: `${options.type}.started`, category: options.category, source: options.source, title: options.title, state: "started" });
  try {
    const result = await run();
    publishAppEvent({ key: options.key, type: `${options.type}.completed`, category: options.category, source: options.source, title: options.doneTitle, state: "completed" });
    return result;
  } catch (cause) {
    publishAppEvent({ key: options.key, type: `${options.type}.failed`, category: options.category, source: options.source, title: options.failTitle, state: "failed" });
    throw cause;
  }
}
