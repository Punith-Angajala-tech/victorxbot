import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, Wallet } from "lucide-react";
import { AccountConfigurationForm } from "@/components/account/AccountConfigurationForm";
import { EmailCenter } from "@/components/account/EmailCenter";
import { AppShell } from "@/components/vx/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getAccountOverview } from "@/lib/account/account.functions";
import { formatIST } from "@/lib/session";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Account Settings" },
      { name: "description", content: "Set up or adjust your private VICTOR-X simulated account profile." },
      { property: "og:title", content: "VICTOR-X Account Settings" },
      { property: "og:description", content: "Configure a private simulated account profile and review its account ID." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountSettingsPage,
});

function AccountSettingsPage() {
  const { user, ready } = useAuth();
  const getOverview = useServerFn(getAccountOverview);
  const [copied, setCopied] = useState(false);
  const overview = useQuery({
    queryKey: ["account-overview", user?.id],
    queryFn: () => getOverview(),
    enabled: user !== null,
    staleTime: 20_000,
  });
  const copyId = async () => {
    const accountId = overview.data?.profile?.account_id;
    if (!accountId || !navigator.clipboard) return;
    await navigator.clipboard.writeText(accountId);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <AppShell>
      <main className="mx-auto max-w-[1100px] px-4 py-8 lg:px-8">
        <header className="mb-8 border-b border-border pb-6">
          <p className="eyebrow">Account configuration</p>
          <h1 className="mt-2 font-display text-2xl font-semibold">Account settings</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Configure a funded or real account profile for simulation only. No funds, broker connections, or orders are involved.</p>
        </header>
        {!ready ? (
          <p className="py-8 text-sm text-muted-foreground">Checking your account session…</p>
        ) : !user ? (
          <section className="border-y border-border py-8">
            <h2 className="text-lg font-semibold">Sign in to configure your account</h2>
            <Button asChild className="mt-4"><Link to="/auth">Sign in</Link></Button>
          </section>
        ) : overview.isLoading ? (
          <p className="py-8 text-sm text-muted-foreground">Loading your account…</p>
        ) : overview.error ? (
          <p role="alert" className="py-8 text-sm text-destructive">Account details could not be loaded. Try again shortly.</p>
        ) : (
          <div className="space-y-8">
            <section className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">VICTOR-X Account ID</p>
                <p className="num mt-2 break-all font-mono text-xl font-semibold">{overview.data?.profile?.account_id ?? "Not available"}</p>
                <p className="mt-2 text-xs text-muted-foreground">Account email: {user.email ?? "Unavailable"}</p>
                {overview.data?.profile?.created_at && <p className="mt-1 text-xs text-muted-foreground">Created {formatIST(Date.parse(overview.data.profile.created_at), { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} IST</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void copyId()} disabled={!overview.data?.profile?.account_id}>
                  {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy ID"}
                </Button>
                {overview.data?.wallet && <Button asChild variant="outline"><Link to="/wallet"><Wallet />Open wallet</Link></Button>}
              </div>
            </section>
            {overview.data?.profile?.account_id === null && <p role="alert" className="text-sm text-warning">Your Account ID is still being prepared. Refresh this page in a moment.</p>}
            <section aria-labelledby="profile-form-title">
              <div className="mb-5">
                <h2 id="profile-form-title" className="font-display text-lg font-semibold">{overview.data?.configuration ? "Adjust simulated account limits" : "Set up your simulated account"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">Starting balance and profile type are fixed after setup; informational limits remain editable.</p>
              </div>
              <AccountConfigurationForm
                userId={user.id}
                configuration={overview.data?.configuration ?? null}
                onSaved={() => { void overview.refetch(); }}
              />
            </section>
            <EmailCenter userId={user.id} />
          </div>
        )}
      </main>
    </AppShell>
  );
}