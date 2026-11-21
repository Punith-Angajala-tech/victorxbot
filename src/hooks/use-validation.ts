import { useCallback, useEffect, useState } from "react";
import { browserValidationStore, VALIDATION_STORAGE_KEY } from "@/lib/validation/store";
import type { ValidationReport } from "@/lib/validation/types";

export function useValidationHistory() {
  const [reports, setReports] = useState<ValidationReport[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      try {
        setReports(browserValidationStore().load());
        setError(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Validation history could not be read.");
      } finally {
        setReady(true);
      }
    };
    refresh();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === VALIDATION_STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const append = useCallback((report: ValidationReport): boolean => {
    try {
      setReports(browserValidationStore().append(report));
      setError(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Validation report could not be saved.");
      return false;
    }
  }, []);

  return { reports, ready, error, append };
}