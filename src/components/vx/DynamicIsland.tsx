import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  KeyRound,
  Loader2,
  Mail,
  Radio,
  Server,
  Sparkles,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useDynamicIsland } from "@/hooks/use-dynamic-island";
import type { AppEvent, AppEventCategory } from "@/lib/events/types";
import { SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

const CATEGORY_ICON: Record<AppEventCategory, LucideIcon> = {
  auth: KeyRound,
  gmail: Mail,
  market: Radio,
  signal: Sparkles,
  wallet: CircleDollarSign,
  system: Server,
};

function tone(event: AppEvent): string {
  if (event.severity === "critical") return "text-bear";
  if (event.severity === "warning") return "text-warning";
  if (event.severity === "success") return "text-bull";
  return "text-info";
}

function StatusIcon({ event }: { event: AppEvent }) {
  if (!event.done) return <Loader2 className="size-4 animate-spin" strokeWidth={2.4} />;
  if (event.state === "failed") return <XCircle className="size-4" strokeWidth={2.4} />;
  if (event.state === "warning") return <AlertTriangle className="size-4" strokeWidth={2.4} />;
  if (event.state === "completed") return <CheckCircle2 className="size-4" strokeWidth={2.4} />;
  const Icon = CATEGORY_ICON[event.category];
  return <Icon className="size-4" strokeWidth={2.4} />;
}

function timeAgo(ts: number, now: number): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
}

/**
 * iOS-inspired Dynamic Island. A compact black-glass capsule fixed to the top edge that
 * springs open for real AppEventBus activity, then contracts. Tap to reopen recent activity.
 */
export function DynamicIsland() {
  const { view, history, dismiss } = useDynamicIsland();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const primary = view.primary?.latest ?? null;
  const expanded = open || view.mode === "expanded";
  const now = Date.now();

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close as (e: Event) => void);
    window.addEventListener("keydown", close as (e: Event) => void);
    return () => {
      window.removeEventListener("pointerdown", close as (e: Event) => void);
      window.removeEventListener("keydown", close as (e: Event) => void);
    };
  }, [open]);

  const width = open ? 380 : primary ? (primary.stage || primary.description ? 360 : 300) : 132;
  const transition = reduceMotion ? { duration: 0 } : SPRING.island;
  const last = history[0];
  const dot = !last ? "bg-muted-foreground/50" : last.severity === "critical" ? "bg-bear" : last.severity === "warning" ? "bg-warning" : !last.done ? "bg-info" : "bg-bull";

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-3 pt-2" ref={ref}>
      <motion.div
        role="status"
        aria-live="polite"
        aria-label="VICTOR-X activity"
        initial={reduceMotion ? false : { y: -48, scaleX: 0.6, opacity: 0 }}
        animate={{ y: 0, scaleX: 1, opacity: 1, width, borderRadius: expanded ? 24 : 999 }}
        transition={transition}
        style={{ maxWidth: "calc(100vw - 24px)" }}
        className="island-glass pointer-events-auto relative overflow-hidden text-island-foreground"
      >
        <span aria-hidden className="island-sheen pointer-events-none absolute inset-x-0 top-0 h-1/2" />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Hide recent activity" : "Show recent activity"}
          className="relative block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {primary && !open ? (
              <motion.div
                key={primary.id}
                initial={reduceMotion ? false : { opacity: 0, y: -6, filter: "blur(6px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: 6, filter: "blur(6px)" }}
                transition={transition}
                className="flex items-center gap-3 px-3.5 py-2.5"
              >
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full bg-island-foreground/8", tone(primary))}>
                  <StatusIcon event={primary} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{primary.title}</span>
                  {primary.description && <span className="block truncate text-[11px] text-island-foreground/60">{primary.description}</span>}
                  {primary.stage && (
                    <span className="mt-1.5 flex gap-1" aria-label={`Stage ${primary.stage.index} of ${primary.stage.total}: ${primary.stage.label}`}>
                      {Array.from({ length: primary.stage.total }, (_, i) => (
                        <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", i < (primary.stage?.index ?? 0) ? "bg-primary" : "bg-island-foreground/15")} />
                      ))}
                    </span>
                  )}
                </span>
                {view.queued > 0 && <span className="num shrink-0 rounded-full bg-island-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold">+{view.queued}</span>}
              </motion.div>
            ) : !open ? (
              <motion.div key="compact" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex h-8 items-center justify-center gap-2 px-3">
                <span className={cn("size-1.5 rounded-full", dot, last && !last.done && "animate-pulse")} />
                <span className="font-display text-[11px] font-bold tracking-[0.18em]">VICTOR-X</span>
              </motion.div>
            ) : (
              <motion.div key="history-head" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2 px-4 pt-3 pb-1">
                <Activity className="size-3.5 text-island-foreground/60" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-island-foreground/60">Recent activity</span>
              </motion.div>
            )}
          </AnimatePresence>
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.ul
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={transition}
              className="max-h-[50vh] overflow-y-auto px-2 pb-2"
            >
              {history.length === 0 && <li className="px-2 py-3 text-xs text-island-foreground/60">No activity yet in this session.</li>}
              {history.slice(0, 12).map((event) => (
                <li key={event.id} className="flex items-start gap-2.5 rounded-xl px-2 py-2">
                  <span className={cn("mt-0.5", tone(event))}><StatusIcon event={{ ...event, done: true }} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{event.title}</span>
                    <span className="block truncate text-[10px] text-island-foreground/55">{event.source}{event.description ? ` · ${event.description}` : ""}</span>
                  </span>
                  <span className="num shrink-0 text-[10px] text-island-foreground/50">{timeAgo(event.timestamp, now)}</span>
                </li>
              ))}
              {view.primary && (
                <li className="px-2 pt-1">
                  <button type="button" className="text-[10px] font-medium text-island-foreground/60 underline-offset-2 hover:underline" onClick={() => { if (view.primary) dismiss(view.primary.key); setOpen(false); }}>
                    Dismiss current activity
                  </button>
                </li>
              )}
            </motion.ul>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
