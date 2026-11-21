import type { Provenance } from "../market/types";
import type { ModelType } from "./config";
import type { LabelDefinition } from "./labels";
import { hashString } from "./math";
import type { ClassificationMetrics } from "./ml/metrics";
import type { Hyper } from "./ml/models";
import type { Standardiser } from "./ml/service";

/**
 * QuantModelRegistry — candidate → validated / rejected → active, with archived versions and
 * rollback. Transitions are pure functions over the registry state, so every promotion is
 * all-or-nothing and auditable.
 */

export type ModelStatus = "candidate" | "validated" | "rejected" | "archived";

export interface PromotionCheck {
  id: "provenance" | "reproducible" | "features-documented" | "chronological" | "samples" | "oos-performance" | "robustness" | "no-leakage" | "approval";
  label: string;
  ok: boolean;
  detail: string;
}

export interface RegistryEntry {
  modelId: string;
  version: number;
  type: ModelType;
  label: string;
  status: ModelStatus;
  experimentId: string;
  datasetId: string;
  datasetProvenance: Provenance;
  timeframe: string;
  features: string[];
  featureSchemaHash: string;
  labelDefinition: LabelDefinition;
  periods: { train: [number, number]; validation: [number, number]; test: [number, number] };
  hyperparameters: Hyper;
  metrics: { validation: ClassificationMetrics | null; test: ClassificationMetrics | null };
  checks: PromotionCheck[];
  standardiser: Standardiser;
  artifact: unknown;
  checksum: string;
  trainedAt: number;
  registeredAt: number;
  approval: { by: string; at: number } | null;
}

export interface AuditEvent {
  at: number;
  action: "register" | "validate" | "reject" | "activate" | "rollback" | "archive" | "evidence" | "evidence-rejected";
  modelId: string | null;
  note: string;
}

export interface RegistryState {
  entries: RegistryEntry[];
  activeId: string | null;
  /** Previously active model ids, most recent last — used for rollback. */
  activeHistory: string[];
  audit: AuditEvent[];
}

export const emptyRegistry = (): RegistryState => ({ entries: [], activeId: null, activeHistory: [], audit: [] });

export const artifactChecksum = (artifact: unknown) => hashString(JSON.stringify(artifact));

const log = (s: RegistryState, e: AuditEvent): AuditEvent[] => [...s.audit, e].slice(-300);

export function registerCandidate(s: RegistryState, e: Omit<RegistryEntry, "version" | "status" | "checksum" | "approval">, now: number): RegistryState {
  if (s.entries.some((x) => x.modelId === e.modelId && x.experimentId === e.experimentId)) return s; // duplicate registration
  const version = s.entries.filter((x) => x.type === e.type && x.timeframe === e.timeframe).length + 1;
  const entry: RegistryEntry = { ...e, version, status: "candidate", checksum: artifactChecksum(e.artifact), approval: null };
  return { ...s, entries: [...s.entries, entry], audit: log(s, { at: now, action: "register", modelId: e.modelId, note: `${e.label} v${version} registered as candidate` }) };
}

/** Independent validation decision. Approval is required; any failed check rejects the model. */
export function decide(s: RegistryState, modelId: string, approval: { by: string; confirmed: boolean }, now: number): RegistryState {
  const entry = s.entries.find((e) => e.modelId === modelId);
  if (!entry || entry.status !== "candidate") return s;
  const checks = entry.checks.map((c) => (c.id === "approval" ? { ...c, ok: approval.confirmed, detail: approval.confirmed ? `Approved by ${approval.by}` : "Not approved" } : c));
  const failed = checks.filter((c) => !c.ok && c.id !== "approval");
  if (!approval.confirmed && failed.length === 0) return s;
  const status: ModelStatus = failed.length ? "rejected" : "validated";
  const next = { ...entry, checks, status, approval: status === "validated" ? { by: approval.by, at: now } : null };
  return {
    ...s,
    entries: s.entries.map((e) => (e.modelId === modelId ? next : e)),
    audit: log(s, { at: now, action: status === "validated" ? "validate" : "reject", modelId, note: status === "validated" ? `Validated by ${approval.by}` : `Rejected: ${failed.map((f) => f.label).join(", ")}` }),
  };
}

/** Make a validated model the active research-evidence provider. Verifies the artifact checksum first. */
export function activate(s: RegistryState, modelId: string, now: number): RegistryState {
  const entry = s.entries.find((e) => e.modelId === modelId);
  if (!entry || entry.status !== "validated") throw new Error("Only validated models can be activated");
  if (artifactChecksum(entry.artifact) !== entry.checksum) throw new Error("Model artifact checksum mismatch — artifact corrupted");
  if (s.activeId === modelId) return s;
  return { ...s, activeId: modelId, activeHistory: s.activeId ? [...s.activeHistory, s.activeId] : s.activeHistory, audit: log(s, { at: now, action: "activate", modelId, note: `${entry.label} v${entry.version} activated` }) };
}

/** Return to the previously active validated model (or none). */
export function rollback(s: RegistryState, now: number): RegistryState {
  const hist = [...s.activeHistory];
  let prev: string | null = null;
  while (hist.length) {
    const id = hist.pop()!;
    if (s.entries.find((e) => e.modelId === id)?.status === "validated") {
      prev = id;
      break;
    }
  }
  return { ...s, activeId: prev, activeHistory: hist, audit: log(s, { at: now, action: "rollback", modelId: prev, note: prev ? `Rolled back to ${prev}` : "Rolled back — no active model" }) };
}

export function archive(s: RegistryState, modelId: string, now: number): RegistryState {
  return {
    ...s,
    activeId: s.activeId === modelId ? null : s.activeId,
    entries: s.entries.map((e) => (e.modelId === modelId ? { ...e, status: "archived" as const } : e)),
    audit: log(s, { at: now, action: "archive", modelId, note: "Archived" }),
  };
}

export function appendAudit(s: RegistryState, e: AuditEvent): RegistryState {
  return { ...s, audit: log(s, e) };
}
