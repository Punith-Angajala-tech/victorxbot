import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, RefreshCw } from "lucide-react";
import { SignalCardOverlay } from "@/components/account/SignalCardOverlay";
import { SignalWorkflowCard } from "@/components/account/SignalWorkflowCard";
import { AppShell } from "@/components/vx/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { listSignalWorkspace } from "@/lib/account/account.functions";
import type { Tables } from "@/integrations/supabase/types";

export const Route = createFileRoute("/active-signals")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Active Signals" },
      { name: "description", content: "Review current VICTOR-X analytical signals, record Taken or Skipped selections, and enter manual simulated outcomes." },
      { property: "og:title", content: "VICTOR-X Active Signals" },
      { property: "og:description", content: "Manage active analytical signals and manually recorded simulation outcomes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ActiveSignalsPage,
});

function ActiveSignalsPage() {
  const { user, ready } = useAuth();
  const listFn = useServerFn(listSignalWorkspace);
  const [openedSignal, setOpenedSignal] = useState<Tables<"signal_records"> | null>(null);
  const query = useQuery({
    queryKey: ["signal-workspace", user?.id, "active"],
    queryFn: () => listFn({ data: { scope: "active", offset: 0, limit: 100 } }),
    enabled: user !== null,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
  const actionById = new Map((query.data?.actions ?? []).map((item) => [item.signal_id, item]));
  const outcomeById = new Map((query.data?.outcomes ?? []).map((item) => [item.signal_id, item]));

  return (
    <AppShell>
      <main className="mx-auto max-w-[1240px] px-4 py-8 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="eyebrow">Signal desk</p>
            <h1 className="mt-2 font-display text-2xl font-semibold">Active Signals</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Current analytical signals and taken signals awaiting a manually recorded result. No order execution.</p>
          </div>
          {user && <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw />Refresh</Button>}
        </header>
        {!ready ? (
          <p className="py-8 text-sm text-muted-foreground">Checking your account session…</p>
        ) : !user ? (
          <section className="border-b border-border py-8">
            <h2 className="text-lg font-semibold">Sign in to manage signals</h2>
            <Button asChild className="mt-4"><Link to="/auth">Sign in</Link></Button>
          </section>
        ) : query.isLoading ? (
          <p className="py-8 text-sm text-muted-foreground">Loading active signal records…</p>
        ) : query.error ? (
          <p role="alert" className="py-8 text-sm text-destructive">Active signals could not be loaded. Try again shortly.</p>
        ) : query.data?.signals.length ? (
          <ul className="mt-6 space-y-4">
            {query.data.signals.map((signal) => (
              <li key={signal.id}>
                <SignalWorkflowCard
                  signal={signal}
                  action={actionById.get(signal.id) ?? null}
                  outcome={outcomeById.get(signal.id) ?? null}
                  outcomeEvents={query.data?.outcomeEvents.filter((event) => event.signal_id === signal.id) ?? []}
                  onOpenSignal={setOpenedSignal}
                  onRefresh={() => void query.refetch()}
                />
              </li>
            ))}
          </ul>
        ) : (
          <section className="border-b border-border py-12 text-center">
            <Activity className="mx-auto size-6 text-muted-foreground" />
            <h2 className="mt-3 text-base font-semibold">No active signals</h2>
            <p className="mt-2 text-sm text-muted-foreground">Approved signals appear here after the engine records them. No sample signals are shown.</p>
            <Button asChild variant="outline" className="mt-4"><Link to="/">Return to dashboard</Link></Button>
          </section>
        )}
      </main>
      <SignalCardOverlay signal={openedSignal} open={openedSignal !== null} onMinimize={() => setOpenedSignal(null)} />
    </AppShell>
  );
}