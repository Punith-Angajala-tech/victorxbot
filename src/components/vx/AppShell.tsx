import {
  Bot,
  FlaskConical,
  History,
  LayoutGrid,
  LineChart,
  Microscope,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  icon: LucideIcon;
  stage?: number;
  to?: "/" | "/research" | "/validation";
}

const NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutGrid, to: "/" },
  { label: "Research lab", icon: FlaskConical, to: "/research" },
  { label: "Validation", icon: ShieldCheck, to: "/validation" },
  { label: "Analysis history", icon: History, stage: 6 },
  { label: "Research history", icon: Microscope, stage: 6 },
  { label: "Market projections", icon: LineChart, stage: 7 },
  { label: "Natasha AI", icon: Bot, stage: 7 },
  { label: "Settings", icon: Settings, stage: 8 },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (r) => r.location.pathname });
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
          {NAV.map((n) => {
            const active = n.to !== undefined && path === n.to;
            const cls = cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium",
              active ? "bg-sidebar-accent text-sidebar-accent-foreground" : n.to ? "text-foreground/80 hover:bg-sidebar-accent/60" : "text-muted-foreground",
            );
            const body = (
              <>
                <n.icon className={cn("size-4", active && "text-primary")} />
                <span className="flex-1">{n.label}</span>
                {n.stage && <span className="num text-[9px] font-semibold tracking-wider text-muted-foreground/60 uppercase">S{n.stage}</span>}
              </>
            );
            return n.to ? (
              <Link key={n.label} to={n.to} className={cls} aria-current={active ? "page" : undefined}>
                {body}
              </Link>
            ) : (
              <div key={n.label} aria-disabled className={cls}>
                {body}
              </div>
            );
          })}
        </nav>
        <div className="mt-auto rounded-2xl border border-border bg-muted/40 p-3 text-[10px] leading-relaxed text-muted-foreground">
          Research platform. No order execution, no real-money trading. Not financial advice.
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center gap-2.5 px-4 pt-4 lg:hidden">
          <Logo />
          <span className="font-display text-[15px] font-bold tracking-tight">VICTOR-X</span>
          <nav className="ml-auto flex gap-1 text-xs font-medium" aria-label="Pages">
            {NAV.map((n) => n.to ? (
              <Link key={n.label} to={n.to} aria-label={n.label} className={cn("flex size-9 items-center justify-center rounded-lg px-2.5 py-1.5 sm:h-auto sm:w-auto", path === n.to ? "bg-muted text-foreground" : "text-muted-foreground")}>
                <n.icon className="size-4 sm:hidden" />
                <span className="hidden sm:inline">{n.label}</span>
              </Link>
            ) : null)}
          </nav>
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
