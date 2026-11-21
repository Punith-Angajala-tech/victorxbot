import {
  Bot,
  FlaskConical,
  FunctionSquare,
  History,
  LayoutGrid,
  LineChart,
  Microscope,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  icon: LucideIcon;
  stage?: number;
  active?: boolean;
}

const NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutGrid, active: true },
  { label: "Analysis history", icon: History, stage: 6 },
  { label: "Research history", icon: Microscope, stage: 6 },
  { label: "Market projections", icon: LineChart, stage: 7 },
  { label: "Mathematical engine", icon: FunctionSquare, stage: 5 },
  { label: "Strategy laboratory", icon: FlaskConical, stage: 5 },
  { label: "Algorithm validation", icon: ShieldCheck, stage: 5 },
  { label: "Natasha AI", icon: Bot, stage: 7 },
  { label: "Settings", icon: Settings, stage: 8 },
];

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar/70 px-3 py-5 backdrop-blur-xl lg:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Logo />
          <div>
            <div className="font-display text-[15px] font-bold tracking-tight">VICTOR-X</div>
            <div className="text-[10px] tracking-wider text-muted-foreground uppercase">XAUUSD intelligence</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Modules">
          {NAV.map((n) => (
            <div
              key={n.label}
              aria-current={n.active ? "page" : undefined}
              aria-disabled={!n.active}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium",
                n.active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-muted-foreground",
              )}
            >
              <n.icon className={cn("size-4", n.active && "text-primary")} />
              <span className="flex-1">{n.label}</span>
              {n.stage && <span className="num text-[9px] font-semibold tracking-wider text-muted-foreground/60 uppercase">S{n.stage}</span>}
            </div>
          ))}
        </nav>
        <div className="mt-auto rounded-2xl border border-border bg-muted/40 p-3 text-[10px] leading-relaxed text-muted-foreground">
          Research platform. No order execution, no real-money trading. Not financial advice.
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center gap-2.5 px-4 pt-4 lg:hidden">
          <Logo />
          <span className="font-display text-[15px] font-bold tracking-tight">VICTOR-X</span>
        </header>
        {children}
      </div>
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path d="M8 9l8 14 8-14" className="fill-none stroke-primary-foreground" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11 9h10" className="fill-none stroke-primary-foreground/50" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
