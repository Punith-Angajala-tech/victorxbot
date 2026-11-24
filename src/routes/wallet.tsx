import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownRight, ArrowUpRight, CircleDollarSign } from "lucide-react";
import { AppShell } from "@/components/vx/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getAccountOverview } from "@/lib/account/account.functions";
import { formatIST } from "@/lib/session";
import { cn } from "@/lib/utils";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const Route = createFileRoute("/wallet")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Simulated Wallet" },
      { name: "description", content: "Review simulated balances and the immutable ledger of manually recorded VICTOR-X outcomes." },
      { property: "og:title", content: "VICTOR-X Simulated Wallet" },
      { property: "og:description", content: "Track simulated account balances and audited outcome adjustments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WalletPage,
});

function WalletPage() {
  const { user, ready } = useAuth();
  const getOverview = useServerFn(getAccountOverview);
  const query = useQuery({
    queryKey: ["account-overview", user?.id],
    queryFn: () => getOverview(),
    enabled: user !== null,
    staleTime: 20_000,
  });
  const data = query.data;
  const config = data?.configuration;
  const wallet = data?.wallet;

  return (
    <AppShell>
      <main className="mx-auto max-w-[1240px] px-4 py-8 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="eyebrow">Simulated account</p>
            <h1 className="mt-2 font-display text-2xl font-semibold">Wallet</h1>
            <p className="mt-2 text-sm text-muted-foreground">All figures are simulation records, not money held or traded by VICTOR-X.</p>
          </div>
          {user && <Button asChild variant="outline"><Link to="/account"><CircleDollarSign />Account settings</Link></Button>}
        </header>
        {!ready ? (
          <p className="py-8 text-sm text-muted-foreground">Checking your account session…</p>
        ) : !user ? (
          <section className="border-b border-border py-8">
            <h2 className="text-lg font-semibold">Sign in to view your simulated wallet</h2>
            <Button asChild className="mt-4"><Link to="/auth">Sign in</Link></Button>
          </section>
        ) : query.isLoading ? (
          <p className="py-8 text-sm text-muted-foreground">Loading simulated ledger…</p>
        ) : query.error ? (
          <p role="alert" className="py-8 text-sm text-destructive">Wallet details could not be loaded. Try again shortly.</p>
        ) : !config || !wallet ? (
          <section className="border-b border-border py-8">
            <h2 className="text-lg font-semibold">Finish account setup first</h2>
            <p className="mt-2 text-sm text-muted-foreground">Choose a profile and starting balance before the simulated wallet is created.</p>
            <Button asChild className="mt-4"><Link to="/account">Set up account</Link></Button>
          </section>
        ) : (
          <>
            <section className="mt-7 grid grid-cols-2 gap-x-5 gap-y-6 border-b border-border pb-7 sm:grid-cols-3 xl:grid-cols-5" aria-label="Simulated wallet summary">
              <Metric label="Account ID" value={data.profile?.account_id ?? "Unavailable"} />
              <Metric label="Account profile" value={config.account_type === "funded" ? "Funded" : "Real profile"} />
              <Metric label="Starting balance" value={currency.format(wallet.starting_balance)} />
              <Metric label="Current simulated balance" value={currency.format(wallet.current_balance)} emphasis />
              <Metric label="Available simulated balance" value={currency.format(wallet.current_balance)} />
              <Metric label="Daily simulated P/L · IST" value={currency.format(data.todayPnl)} tone={data.todayPnl > 0 ? "text-bull" : data.todayPnl < 0 ? "text-bear" : undefined} />
              <Metric label="Configured risk ratio" value={String(config.risk_ratio)} />
              <Metric label="Daily profit limit" value={`${currency.format(config.daily_profit_limit_usd ?? 0)}${config.daily_profit_limit_pct === null ? "" : ` · ${config.daily_profit_limit_pct}%`}`} />
              <Metric label="Daily loss limit" value={`${currency.format(config.daily_loss_limit_usd ?? 0)}${config.daily_loss_limit_pct === null ? "" : ` · ${config.daily_loss_limit_pct}%`}`} />
              <Metric label="Account created" value={data.profile?.created_at ? `${formatIST(Date.parse(data.profile.created_at), { day: "2-digit", month: "short", year: "numeric" })} IST` : "Unavailable"} />
            </section>
            <p className="mt-4 text-xs text-muted-foreground">No balance is reserved when a signal is marked TAKEN. Available balance equals current simulated balance; configured limits are informational only.</p>

            <section className="mt-9" aria-labelledby="ledger-title">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h2 id="ledger-title" className="font-display text-lg font-semibold">Wallet ledger</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Opening balance and manually recorded outcome adjustments.</p>
                </div>
                <span className="text-[10px] uppercase text-muted-foreground">{data.ledger.length} recent entries</span>
              </div>
              {data.ledger.length === 0 ? (
                <p className="py-8 text-sm text-muted-foreground">No ledger entries yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.ledger.slice(0, 40).map((entry) => (
                    <li key={entry.id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 py-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{entry.entry_kind.replaceAll("_", " ")}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">{entry.signal_id ? "Linked signal" : entry.entry_kind === "opening_balance" ? "Starting simulated profile" : "Manual simulated adjustment"}</p>
                      </div>
                      <p className={cn("num flex items-center gap-1 text-sm font-semibold", entry.recorded_pnl > 0 ? "text-bull" : entry.recorded_pnl < 0 ? "text-bear" : "text-muted-foreground")}>
                        {entry.recorded_pnl > 0 ? <ArrowUpRight className="size-3.5" /> : entry.recorded_pnl < 0 ? <ArrowDownRight className="size-3.5" /> : null}
                        {currency.format(entry.recorded_pnl)}
                      </p>
                      <p className="num text-xs text-muted-foreground">Balance {currency.format(entry.new_balance)}</p>
                      <p className="num text-[10px] text-muted-foreground">{formatIST(Date.parse(entry.created_at), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}

function Metric({ label, value, tone, emphasis = false }: { label: string; value: string; tone?: string | undefined; emphasis?: boolean }) {
  return (
    <div className="min-w-0 border-l border-border pl-3">
      <dt className="text-[10px] uppercase text-muted-foreground">{label}</dt>
      <dd className={cn("num mt-1 break-words", emphasis ? "text-lg font-semibold" : "text-sm font-medium", tone)}>{value}</dd>
    </div>
  );
}