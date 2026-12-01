import { motion } from "framer-motion";
import type { SignalMode } from "@/lib/engine/scalper/mode";
import { cn } from "@/lib/utils";

const MODES: { id: SignalMode; label: string; hint: string }[] = [
  { id: "STANDARD", label: "Standard", hint: "Four-layer engine" },
  { id: "SCALPER", label: "Scalper", hint: "1H · 15M · 5M · 1M setups" },
];

export function SignalModeSelector({ mode, onChange, disabled }: { mode: SignalMode; onChange: (m: SignalMode) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Signal mode" className="glass relative grid grid-cols-2 gap-1 rounded-2xl border border-hairline p-1">
      {MODES.map((m) => {
        const active = m.id === mode;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(m.id)}
            className={cn("relative z-0 rounded-xl px-3 py-2 text-left transition-colors disabled:opacity-60", active ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {active && <motion.span layoutId="signal-mode-pill" transition={{ type: "spring", stiffness: 420, damping: 34 }} className="absolute inset-0 -z-10 rounded-xl border border-primary/50 bg-gradient-to-br from-primary/25 to-muted/60 shadow-[0_0_24px_-8px_var(--color-primary)]" />}
            <span className="block text-xs font-semibold uppercase tracking-[0.14em]">{m.label}</span>
            <span className="block text-[10px] text-muted-foreground">{m.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
