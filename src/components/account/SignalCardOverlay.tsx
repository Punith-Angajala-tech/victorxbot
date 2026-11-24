import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProvenanceBadge, Tag } from "@/components/vx/Badges";
import { useNow } from "@/hooks/use-now";
import { formatIST } from "@/lib/session";
import type { Json, Tables } from "@/integrations/supabase/types";
import { cn } from "@/lib/utils";

type SignalRow = Tables<"signal_records">;

function readEntryZone(value: Json | null): { low: number; high: number } | null {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  const low = value["low"];
  const high = value["high"];
  return typeof low === "number" && typeof high === "number" ? { low, high } : null;
}

function targetLevels(value: Json | null): number[] {
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number" && Number.isFinite(item)) : [];
}

function price(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function Countdown({ expiresAt, now }: { expiresAt: string | null; now: number | null }) {
  if (!expiresAt) return <span className="num">No expiry recorded</span>;
  if (now === null) return <span className="num">--:--</span>;
  const remaining = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000));
  const minutes = Math.floor(remaining / 60).toString().padStart(2, "0");
  const seconds = (remaining % 60).toString().padStart(2, "0");
  return <span className={cn("num", remaining === 0 && "text-muted-foreground")}>{remaining === 0 ? "Expired" : `${minutes}:${seconds}`}</span>;
}

export function SignalCardOverlay({
  signal,
  open,
  onMinimize,
}: {
  signal: SignalRow | null;
  open: boolean;
  onMinimize: () => void;
}) {
  const now = useNow(1000);
  if (!signal) return null;
  const isBuy = signal.direction === "LONG";
  const tone = isBuy ? "text-bull" : "text-bear";
  const entry = readEntryZone(signal.entry_zone);
  const targetList = targetLevels(signal.targets);
  const targetOne = targetList[0] ?? null;
  const targetTwo = targetList[1] ?? null;
  const analysisAt = Date.parse(signal.analysis_at);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next) onMinimize(); }}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild>
              <motion.div className="fixed inset-0 z-50 bg-background/55 backdrop-blur-lg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild>
              <motion.section
                key={signal.id}
                initial={{ opacity: 0, scale: 0.92, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: { type: "spring", stiffness: 240, damping: 24 } }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                className="glass fixed left-1/2 top-1/2 z-[51] w-[min(92vw,760px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden border-border p-5 shadow-2xl sm:p-8"
                aria-describedby="signal-overlay-description"
              >
                <div className={cn("pointer-events-none absolute inset-x-0 top-0 h-px", isBuy ? "bg-bull" : "bg-bear")} />
                <header className="flex items-start gap-4">
                  <div className={cn("flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted", tone)}>
                    {isBuy ? <ArrowUpRight className="size-6" /> : <ArrowDownRight className="size-6" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <DialogPrimitive.Title className={cn("font-display text-2xl font-semibold", tone)}>{isBuy ? "BUY" : "SELL"}</DialogPrimitive.Title>
                      <Tag tone={signal.current_status === "ACTIVE" || signal.current_status === "UPDATED" ? "bull" : "warn"}>{signal.current_status.replaceAll("_", " ")}</Tag>
                      <ProvenanceBadge provenance={signal.provenance as "live" | "historical" | "sample" | "simulated"} />
                    </div>
                    <p className="num mt-1 break-all text-xs text-muted-foreground">{signal.id}</p>
                    <DialogPrimitive.Description id="signal-overlay-description" className="mt-2 text-xs text-muted-foreground">
                      Analytical levels from the stored VICTOR-X signal. This is not an order or proof of execution.
                    </DialogPrimitive.Description>
                  </div>
                  <DialogPrimitive.Close asChild>
                    <Button variant="ghost" size="icon" title="Minimize signal card" aria-label="Minimize signal card" onClick={onMinimize}>
                      <Minimize2 />
                    </Button>
                  </DialogPrimitive.Close>
                </header>

                <dl className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-3">
                  <PriceCell label="Entry reference" value={price(signal.reference_price)} />
                  <PriceCell label="Entry zone" value={entry ? `${price(entry.low)} – ${price(entry.high)}` : "Unavailable"} />
                  <PriceCell label="TP1" value={price(targetOne)} positive />
                  <PriceCell label="TP2" value={price(targetTwo)} positive />
                  <PriceCell label="Stop / invalidation" value={price(signal.invalidation_level)} negative />
                  <PriceCell label="Remaining validity" value={<Countdown expiresAt={signal.expires_at} now={now} />} />
                </dl>

                <footer className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>Generated <span className="num text-foreground">{Number.isFinite(analysisAt) ? `${formatIST(analysisAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })} IST` : "Unavailable"}</span></p>
                    <p>Evidence <span className="num text-foreground">{signal.analytical_score.toFixed(1)}/100</span> · Validation <span className="text-foreground">{signal.validation_status}</span></p>
                  </div>
                  <Button variant="outline" onClick={onMinimize}>Keep in Active Signals</Button>
                </footer>
              </motion.section>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

function PriceCell({ label, value, positive = false, negative = false }: { label: string; value: React.ReactNode; positive?: boolean; negative?: boolean }) {
  return (
    <div className="min-w-0 bg-card/90 p-3 sm:p-4">
      <dt className="text-[10px] uppercase text-muted-foreground">{label}</dt>
      <dd className={cn("num mt-1 break-words text-sm font-semibold", positive && "text-bull", negative && "text-bear")}>{value}</dd>
    </div>
  );
}