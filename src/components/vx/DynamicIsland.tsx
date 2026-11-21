import { AnimatePresence, motion } from "framer-motion";
import { Activity, AlertTriangle, Calculator, CheckCircle2, Layers, Newspaper, RefreshCw, ScanLine } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { fmtPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

export type IslandState = "idle" | "sync" | "scanning" | "structure" | "validation" | "completed" | "news" | "warning";

const CONFIG: Record<IslandState, { label: string; icon: LucideIcon; tone: string; expanded: boolean; spin?: boolean }> = {
  idle: { label: "Monitoring", icon: Activity, tone: "text-muted-foreground", expanded: false },
  sync: { label: "Synchronizing data", icon: RefreshCw, tone: "text-info", expanded: true, spin: true },
  scanning: { label: "Scanning market", icon: ScanLine, tone: "text-info", expanded: true },
  structure: { label: "Structural analysis", icon: Layers, tone: "text-warning", expanded: true },
  validation: { label: "Mathematical validation", icon: Calculator, tone: "text-warning", expanded: true },
  completed: { label: "Analysis completed", icon: CheckCircle2, tone: "text-bull", expanded: true },
  news: { label: "High-impact news ahead", icon: Newspaper, tone: "text-warning", expanded: true },
  warning: { label: "Connection warning", icon: AlertTriangle, tone: "text-bear", expanded: true },
};

export const ANALYSIS_STEPS: IslandState[] = ["sync", "scanning", "structure", "validation"];

const spring = { type: "spring" as const, stiffness: 380, damping: 30, mass: 0.8 };

export function DynamicIsland({ state, detail, price, step, symbol = "XAU" }: { state: IslandState; detail?: string | undefined; price: number | null; step?: number | undefined; symbol?: string }) {
  const cfg = CONFIG[state];
  const Icon = cfg.icon;
  const running = step !== undefined && step >= 0;

  return (
    <div className="pointer-events-none sticky top-3 z-40 flex justify-center">
      <motion.div
        layout
        transition={spring}
        role="status"
        aria-live="polite"
        className="pointer-events-auto overflow-hidden bg-island text-island-foreground shadow-island"
        style={{ borderRadius: 999 }}
        animate={{ width: cfg.expanded ? 380 : 260 }}
      >
        <motion.div layout transition={spring} className="flex h-11 items-center gap-3 px-4">
          <motion.span
            key={state}
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={spring}
            className={cn("flex shrink-0", cfg.tone)}
          >
            <Icon className={cn("size-4", cfg.spin && "animate-spin")} strokeWidth={2.4} />
          </motion.span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={state + (detail ?? "")}
              initial={{ y: 10, opacity: 0, filter: "blur(4px)" }}
              animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
              exit={{ y: -10, opacity: 0, filter: "blur(4px)" }}
              transition={spring}
              className="min-w-0 flex-1 truncate text-[13px] font-medium"
            >
              {state === "idle" ? "VICTOR-X" : cfg.label}
              {detail && <span className="ml-2 text-muted-foreground">{detail}</span>}
            </motion.span>
          </AnimatePresence>
          <span className="num shrink-0 text-[13px] font-semibold">
            <span className="mr-1.5 text-[10px] font-semibold tracking-wider text-muted-foreground">{symbol}</span>
            {fmtPrice(price)}
          </span>
        </motion.div>
        <AnimatePresence initial={false}>
          {running && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={spring}
              className="px-4 pb-3"
            >
              <div className="flex gap-1.5">
                {ANALYSIS_STEPS.map((s, i) => (
                  <div key={s} className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                    <motion.div
                      className="h-full rounded-full bg-primary"
                      initial={false}
                      animate={{ width: i < step ? "100%" : i === step ? "60%" : "0%" }}
                      transition={{ duration: 0.5, ease: "easeOut" }}
                    />
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
