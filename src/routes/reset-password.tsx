import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { getAccountBootstrap } from "@/lib/account/account.functions";
import { isStrongPassword, passwordStrength } from "@/lib/account/password-strength";
import { useServerFn } from "@tanstack/react-start";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Reset Password" },
      { name: "description", content: "Set a new password for your VICTOR-X account after email recovery verification." },
      { property: "og:title", content: "VICTOR-X Reset Password" },
      { property: "og:description", content: "Securely set a new password after verifying the recovery email." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { user, ready, passwordRecovery } = useAuth();
  const bootstrapFn = useServerFn(getAccountBootstrap);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const checks = passwordStrength(password);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    setRecoveryReady(params.get("type") === "recovery" || passwordRecovery);
  }, [passwordRecovery]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recoveryReady) {
      setError("Open the password recovery email link first.");
      return;
    }
    if (!isStrongPassword(password)) {
      setError("Meet each password strength requirement before continuing.");
      return;
    }
    if (password !== confirmation) {
      setError("The password confirmation does not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw new Error("The new password could not be saved. Request another recovery email and try again.");
      setMessage("Password updated. Checking your account setup…");
      const account = await bootstrapFn();
      await navigate({ to: account.accountSetupComplete ? "/" : "/account", replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Password reset could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-md rounded-lg border border-border bg-card p-6 sm:p-8">
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-5"><Link to="/auth"><ArrowLeft />Back to sign in</Link></Button>
        <p className="eyebrow">VICTOR-X account recovery</p>
        <h1 className="mt-2 text-2xl font-semibold">Set a new password</h1>
        <p className="mt-2 text-sm text-muted-foreground">A valid recovery email is required. This does not ask for your current password.</p>
        {!ready ? (
          <p className="mt-6 text-sm text-muted-foreground">Checking recovery status…</p>
        ) : !recoveryReady || !user ? (
          <p role="alert" className="mt-6 border-y border-border py-4 text-sm text-warning">Recovery verification is not present in this link. Request a new reset email from sign-in.</p>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="recovery-password">New password</Label>
              <div className="relative">
                <Input id="recovery-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="pr-11" />
                <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-0.5" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff /> : <Eye />}</Button>
              </div>
              <StrengthList checks={checks} />
            </div>
            <div className="space-y-2"><Label htmlFor="recovery-confirm">Confirm new password</Label><Input id="recovery-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {message && <p role="status" className="text-sm text-bull">{message}</p>}
            <Button type="submit" className="w-full" disabled={busy || !isStrongPassword(password) || password !== confirmation}>{busy ? "Updating…" : "Update password"}</Button>
          </form>
        )}
      </section>
    </main>
  );
}

function StrengthList({ checks }: { checks: ReturnType<typeof passwordStrength> }) {
  return (
    <ul className="grid grid-cols-2 gap-1 text-[10px] text-muted-foreground">
      {Object.entries({ length: "12+ characters", lowercase: "Lowercase", uppercase: "Uppercase", number: "Number", symbol: "Symbol" }).map(([key, label]) => (
        <li key={key} className="flex items-center gap-1.5">{checks[key as keyof typeof checks] ? <Check className="size-3 text-bull" /> : <span className="size-3 rounded-full border border-border" />}{label}</li>
      ))}
    </ul>
  );
}