/** Structured application events shared by the Dynamic Island, Observatory and services. */
export type AppEventCategory = "auth" | "gmail" | "market" | "signal" | "wallet" | "system";
export type AppEventState = "started" | "progress" | "completed" | "failed" | "warning" | "info";
export type AppEventSeverity = "info" | "success" | "warning" | "critical";

export interface AppEventStage {
  index: number;
  total: number;
  label: string;
}

export interface AppEvent {
  /** Unique event id — the same id is never rendered twice. */
  id: string;
  /** Activity key — later events with the same key update one activity (e.g. one email send). */
  key: string;
  /** Dotted event type, e.g. `auth.otp.requested`, `gmail.email.sent`. */
  type: string;
  category: AppEventCategory;
  /** Service that produced the event, e.g. `EmailAutomationService`. */
  source: string;
  title: string;
  description?: string;
  state: AppEventState;
  severity: AppEventSeverity;
  stage?: AppEventStage;
  /** UTC ms. */
  timestamp: number;
  /** True when the activity has finished (completed, failed or informational). */
  done: boolean;
}

export type AppEventInput = Omit<AppEvent, "id" | "timestamp" | "done" | "severity"> & {
  id?: string;
  timestamp?: number;
  severity?: AppEventSeverity;
  done?: boolean;
};
