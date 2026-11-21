import { VALIDATION_RULES } from "./rules";
import type { ValidationReport } from "./types";

export const VALIDATION_STORAGE_KEY = "victor-x.validation-reports.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function isValidationReport(value: unknown): value is ValidationReport {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row["validationId"] === "string" && typeof row["reportHash"] === "string" && (typeof row["supersedesValidationId"] === "string" || row["supersedesValidationId"] === null) && Array.isArray(row["checks"]) && Array.isArray(row["comparisons"]) && typeof row["createdAtUtc"] === "string";
}

export function createValidationStore(storage?: StorageLike) {
  const getStorage = (): StorageLike => {
    if (storage) return storage;
    if (typeof window === "undefined") throw new Error("Browser storage is unavailable until the page is open.");
    try {
      return window.localStorage;
    } catch {
      throw new Error("Browser storage is blocked; validation reports could not be loaded.");
    }
  };

  const load = (): ValidationReport[] => {
    const target = getStorage();
    let serialized: string | null;
    try {
      serialized = target.getItem(VALIDATION_STORAGE_KEY);
    } catch {
      throw new Error("Browser storage could not be read.");
    }
    if (serialized === null) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch {
      throw new Error("Saved validation history is damaged and was not overwritten.");
    }
    if (!Array.isArray(parsed) || !parsed.every(isValidationReport)) throw new Error("Saved validation history has an invalid format and was not overwritten.");
    return parsed;
  };

  const append = (report: ValidationReport): ValidationReport[] => {
    const target = getStorage();
    const current = load();
    if (current.some((row) => row.validationId === report.validationId)) throw new Error("This finalized validation report already exists; it was not changed.");
    if (report.supersedesValidationId !== null && !current.some((row) => row.validationId === report.supersedesValidationId)) throw new Error("A correction must reference an existing validation report; history was not changed.");
    if (current.length >= VALIDATION_RULES.history.maximumReports) throw new Error("Validation history is full; finalized reports were not replaced.");
    const next = [report, ...current];
    try {
      target.setItem(VALIDATION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      throw new Error("Browser storage could not save this report; previous reports were left unchanged.");
    }
    return next;
  };

  return { load, append };
}

export const browserValidationStore = () => createValidationStore();