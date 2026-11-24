import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportSignalHistory } from "@/lib/email/email.functions";
import { publishEmailStatus } from "@/lib/events/activity";
import { publishAppEvent } from "@/lib/events/bus";

/** Exports the signed-in account's signal history as CSV and reports the export emails. */
export function ExportHistoryButton() {
  const exportFn = useServerFn(exportSignalHistory);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setNote(null);
    const key = `wallet.export:${Date.now()}`;
    publishAppEvent({ key, type: "wallet.export.started", category: "wallet", source: "HistoryExport", title: "Exporting history", state: "started" });
    try {
      const result = await exportFn();
      publishEmailStatus("export-requested", result.requestedEmail, "Export request confirmation");
      if (!result.ok || !result.csv) throw new Error(result.error ?? "Export failed.");
      const url = URL.createObjectURL(new Blob([result.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `victorx-signal-history-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      publishAppEvent({ key, type: "wallet.export.completed", category: "wallet", source: "HistoryExport", title: "Export completed", description: `${result.rows} signals`, state: "completed" });
      publishEmailStatus("export-completed", result.finalEmail, "Export completion notification");
      setNote(`${result.rows} signals exported.`);
    } catch (cause) {
      publishAppEvent({ key, type: "wallet.export.failed", category: "wallet", source: "HistoryExport", title: "Export failed", state: "failed" });
      setNote(cause instanceof Error ? cause.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => void run()} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Download />}Export CSV
      </Button>
      {note && <span role="status" className="text-xs text-muted-foreground">{note}</span>}
    </span>
  );
}
