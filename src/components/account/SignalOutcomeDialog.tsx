import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { recordSignalOutcome } from "@/lib/account/account.functions";
import { recordedHitValue, signedSimulatedPnl, type HitAnswer, type SignalOutcome } from "@/lib/wallet/outcomes";
import type { Tables } from "@/integrations/supabase/types";
import { publishEmailStatus, trackActivity } from "@/lib/events/activity";

type OutcomeRow = Tables<"signal_outcomes">;
type Answer = HitAnswer;

function localDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function answerFrom(value: boolean | null | undefined): Answer {
  return value === true ? "yes" : value === false ? "no" : "";
}

export function SignalOutcomeDialog({ signalId, currentOutcome }: { signalId: string; currentOutcome: OutcomeRow | null }) {
  const { user } = useAuth();
  const saveFn = useServerFn(recordSignalOutcome);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<SignalOutcome | "">("");
  const [amount, setAmount] = useState("");
  const [tp1Hit, setTp1Hit] = useState<Answer>("");
  const [tp2Hit, setTp2Hit] = useState<Answer>("");
  const [slHit, setSlHit] = useState<Answer>("");
  const [outcomeAt, setOutcomeAt] = useState("");
  const [notes, setNotes] = useState("");
  const [amendmentReason, setAmendmentReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAmendment = currentOutcome !== null && currentOutcome.outcome !== "UNRESOLVED";

  const prepare = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setError(null);
    if (!nextOpen) return;
    setOutcome(currentOutcome?.outcome === "UNRESOLVED" ? "" : (currentOutcome?.outcome as SignalOutcome | undefined) ?? "");
    setAmount(currentOutcome ? String(Math.abs(currentOutcome.simulated_pnl)) : "");
    setTp1Hit(answerFrom(currentOutcome?.tp1_hit));
    setTp2Hit(answerFrom(currentOutcome?.tp2_hit));
    setSlHit(answerFrom(currentOutcome?.sl_hit));
    setOutcomeAt(localDateTime(currentOutcome?.outcome_at ?? new Date().toISOString()));
    setNotes(currentOutcome?.notes ?? "");
    setAmendmentReason("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!outcome) {
      setError("Choose an outcome before saving.");
      return;
    }
    if (!outcomeAt || !Number.isFinite(new Date(outcomeAt).getTime())) {
      setError("Enter the outcome timestamp.");
      return;
    }
    if (isAmendment && amendmentReason.trim().length < 3) {
      setError("Explain why this outcome is being amended.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const amountUsd = outcome === "WIN" || outcome === "LOSS" ? Number(amount) : 0;
      const recordedTp1Hit = outcome === "WIN" ? recordedHitValue(tp1Hit) : null;
      const recordedTp2Hit = outcome === "WIN" ? recordedHitValue(tp2Hit) : null;
      const recordedSlHit = outcome === "LOSS" ? recordedHitValue(slHit) : null;
      const signedPnl = signedSimulatedPnl({
        selection: "TAKEN",
        outcome,
        amountUsd,
        tp1Hit: recordedTp1Hit,
        tp2Hit: recordedTp2Hit,
        slHit: recordedSlHit,
        notes: notes.trim() || null,
      });
      const saved = await trackActivity({ key: `wallet.outcome:${signalId}`, category: "wallet", source: "WalletLedger", title: "Recording outcome", doneTitle: "Outcome recorded · ledger updated", failTitle: "Outcome not recorded", type: "wallet.outcome" }, () => saveFn({ data: {
        signalId,
        outcome,
        simulatedPnl: signedPnl,
        tp1Hit: recordedTp1Hit,
        tp2Hit: recordedTp2Hit,
        slHit: recordedSlHit,
        outcomeAt: new Date(outcomeAt).toISOString(),
        notes: notes.trim(),
        ...(isAmendment ? { amendmentReason: amendmentReason.trim() } : {}),
      } }));
      publishEmailStatus(`outcome:${signalId}`, saved.emailStatus, "Outcome confirmation");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["signal-workspace", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["account-overview", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["signal-history", user?.id] }),
      ]);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Outcome could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={prepare}>
      <DialogTrigger asChild>
        <Button size="sm" variant={isAmendment ? "outline" : "default"}>
          <ClipboardCheck />
          {isAmendment ? "Amend result" : currentOutcome?.outcome === "UNRESOLVED" ? "Resolve outcome" : "Record outcome"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isAmendment ? "Amend recorded outcome" : "Record simulated outcome"}</DialogTitle>
          <DialogDescription>Manual simulation only. This is not a verified market result or an executed trade.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`outcome-${signalId}`}>Outcome</Label>
            <Select value={outcome} onValueChange={(value) => setOutcome(value as SignalOutcome)}>
              <SelectTrigger id={`outcome-${signalId}`} aria-label="Outcome"><SelectValue placeholder="Choose outcome" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="WIN">WIN</SelectItem>
                <SelectItem value="LOSS">LOSS</SelectItem>
                <SelectItem value="BREAKEVEN">BREAKEVEN</SelectItem>
                <SelectItem value="UNRESOLVED">UNRESOLVED</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {(outcome === "WIN" || outcome === "LOSS") && (
            <div className="space-y-2">
              <Label htmlFor={`outcome-amount-${signalId}`}>{outcome === "WIN" ? "Recorded simulated profit (USD)" : "Recorded simulated loss (USD)"}</Label>
              <Input id={`outcome-amount-${signalId}`} type="number" min="0.01" step="0.01" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} className="num" />
            </div>
          )}
          {outcome === "WIN" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <AnswerField label="TP1 hit?" value={tp1Hit} onChange={setTp1Hit} />
              <AnswerField label="TP2 hit?" value={tp2Hit} onChange={setTp2Hit} />
            </div>
          )}
          {outcome === "LOSS" && <AnswerField label="Stop loss hit?" value={slHit} onChange={setSlHit} />}
          <div className="space-y-2">
            <Label htmlFor={`outcome-time-${signalId}`}>Outcome timestamp</Label>
            <Input id={`outcome-time-${signalId}`} type="datetime-local" required value={outcomeAt} onChange={(event) => setOutcomeAt(event.target.value)} />
          </div>
          {isAmendment && (
            <div className="space-y-2">
              <Label htmlFor={`amendment-reason-${signalId}`}>Reason for correction</Label>
              <Input id={`amendment-reason-${signalId}`} required minLength={3} maxLength={500} value={amendmentReason} onChange={(event) => setAmendmentReason(event.target.value)} />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor={`outcome-notes-${signalId}`}>Notes <span className="text-muted-foreground">(optional)</span></Label>
            <Input id={`outcome-notes-${signalId}`} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
          {outcome === "UNRESOLVED" && <p className="text-xs text-muted-foreground">Unresolved entries do not change the simulated wallet balance.</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : isAmendment ? "Save audited correction" : "Save outcome"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AnswerField({ label, value, onChange }: { label: string; value: Answer; onChange: (value: Answer) => void }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Select value={value || "choose"} onValueChange={(choice) => onChange(choice === "yes" ? "yes" : choice === "no" ? "no" : "")}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="choose">Choose…</SelectItem>
          <SelectItem value="yes">Yes</SelectItem>
          <SelectItem value="no">No</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}