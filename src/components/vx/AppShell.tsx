import {
  Bot,
  FlaskConical,
  History,
  LayoutGrid,
  Orbit,
  LogIn,
  LogOut,
  Microscope,
  Radio,
  CircleDollarSign,
  Settings,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  icon: LucideIcon;
  stage?: number;
  to?: "/" | "/active-signals" | "/signals" | "/wallet" | "/account" | "/research" | "/validation" | "/observatory" | "/natasha" | "/settings";
}

const NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutGrid, to: "/" },
  { label: "Active signals", icon: Radio, to: "/active-signals" },
  { label: "Signal history", icon: History, to: "/signals" },
  { label: "Wallet", icon: CircleDollarSign, to: "/wallet" },
  { label: "Account settings", icon: UserRound, to: "/account" },
  { label: "Research lab", icon: FlaskConical, to: "/research" },
  { label: "Validation", icon: ShieldCheck, to: "/validation" },
  { label: "Observatory", icon: Orbit, to: "/observatory" },
  { label: "Research history", icon: Microscope, stage: 6 },
  { label: "Natasha AI", icon: Bot, stage: 7, to: "/natasha" },
  { label: "Launch settings", icon: Settings, stage: 8, to: "/settings" },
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
            <div className="text-[10px] tracking-wider text-muted-foreground uppercase">
              XAUUSD intelligence
            </div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Modules">
          {NAV.map((n) => {
            const active = n.to !== undefined && path === n.to;
            const cls = cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : n.to
                  ? "text-foreground/80 hover:bg-sidebar-accent/60"
                  : "text-muted-foreground",
            );
            const body = (
              <>
                <n.icon className={cn("size-4", active && "text-primary")} />
                <span className="flex-1">{n.label}</span>
                {n.stage && (
                  <span className="num text-[9px] font-semibold tracking-wider text-muted-foreground/60 uppercase">
                    S{n.stage}
                  </span>
                )}
              </>
            );
            return n.to ? (
              <Link
                key={n.label}
                to={n.to}
                className={cls}
                aria-current={active ? "page" : undefined}
              >
                {body}
              </Link>
            ) : (
              <div key={n.label} aria-disabled className={cls}>
                {body}
              </div>
            );
          })}
        </nav>
        <div className="mt-auto space-y-3">
          <AccountAccess />
          <div className="rounded-2xl border border-border bg-muted/40 p-3 text-[10px] leading-relaxed text-muted-foreground">
            Research platform. No order execution, no real-money trading. Not financial advice.
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex min-w-0 items-center justify-between gap-3 px-4 pt-4 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo />
            <span className="shrink-0 whitespace-nowrap font-display text-[15px] font-bold tracking-tight">
              VICTOR-X
            </span>
          </div>
          <AccountAccess compact />
        </header>
        <nav className="relative mx-4 mt-3 flex min-w-0 gap-1 overflow-x-auto pb-2 lg:hidden" aria-label="Pages">
          {NAV.map((n) =>
            n.to ? (
              <Link
                key={n.label}
                to={n.to}
                aria-label={n.label}
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-lg",
                  path === n.to ? "bg-muted text-foreground" : "text-muted-foreground",
                )}
              >
                <n.icon className="size-4" />
                <span className="sr-only">{n.label}</span>
              </Link>
            ) : null,
          )}
        </nav>
        {children}
      </div>
    </div>
  );
}

function AccountAccess({ compact = false }: { compact?: boolean }) {
  const { user, ready, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  if (!ready) return null;
  if (!user) {
    return (
      <Button
        asChild
        variant="outline"
        size={compact ? "icon" : "sm"}
        className={compact ? "shrink-0" : "w-full justify-start"}
        aria-label={compact ? "Sign in" : undefined}
      >
        <Link to="/auth">
          <LogIn />
          {!compact && "Sign in to save signals"}
        </Link>
      </Button>
    );
  }
  const handleSignOut = async () => {
    try {
      await signOut();
      setError(null);
      await navigate({ to: "/auth", replace: true });
    } catch {
      setError("Sign out failed. Please try again.");
    }
  };
  return (
    <div className={compact ? "shrink-0" : "space-y-1"}>
      <Button
        variant="ghost"
        size={compact ? "icon" : "sm"}
        className={compact ? "" : "w-full justify-start"}
        onClick={() => void handleSignOut()}
        aria-label={compact ? "Sign out" : undefined}
      >
        <LogOut />
        {!compact && (user.email ?? "Sign out")}
      </Button>
      {!compact && error && (
        <p role="status" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M8 9l8 14 8-14"
        className="fill-none stroke-primary-foreground"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 9h10"
        className="fill-none stroke-primary-foreground/50"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
