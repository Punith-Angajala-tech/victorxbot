import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Mail } from "lucide-react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Account Access" },
      { name: "description", content: "Sign in to VICTOR-X to save and review your own signal history and scheduler settings." },
      { property: "og:title", content: "VICTOR-X Account Access" },
      { property: "og:description", content: "Secure access to your VICTOR-X signal history and scheduler settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthRoute,
});

function AuthRoute() {
  const { user } = useAuth();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode === "sign-in") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        setMessage("You are signed in. Your signal history is available to this account.");
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw signUpError;
        setMessage(data.session ? "Your account is ready." : "Check your email to confirm your account before signing in.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account access could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const socialSignIn = async (provider: "google" | "lovable") => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: window.location.origin });
      if (result.error) throw result.error;
      if (!result.redirected) setMessage("You are signed in. Your signal history is available to this account.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <section className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-xl sm:p-8" aria-labelledby="auth-title">
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-5">
          <Link to="/">
            <ArrowLeft />
            Dashboard
          </Link>
        </Button>
        {user ? (
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Account connected</p>
            <h1 id="auth-title" className="text-2xl font-semibold">{user.email ?? "Signed in"}</h1>
            <p className="text-sm text-muted-foreground">Your saved signal history and scheduler settings belong to this account.</p>
            <Button asChild className="w-full"><Link to="/signals">Open signal history</Link></Button>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase text-muted-foreground">VICTOR-X</p>
            <h1 id="auth-title" className="mt-2 text-2xl font-semibold">{mode === "sign-in" ? "Sign in" : "Create account"}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Sign in to sync signal history and analysis settings.</p>
            <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="account-email">Email</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="account-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="pl-9" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-password">Password</Label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input id="account-password" type="password" autoComplete={mode === "sign-in" ? "current-password" : "new-password"} required value={password} onChange={(event) => setPassword(event.target.value)} className="pl-9" />
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={busy}>{busy ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}</Button>
            </form>
            <div className="my-5 flex items-center gap-3 text-[10px] uppercase text-muted-foreground"><span className="h-px flex-1 bg-border" />Or continue with<span className="h-px flex-1 bg-border" /></div>
            <div className="space-y-2">
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void socialSignIn("google")}>
                <GoogleMark />
                Continue with Google
              </Button>
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void socialSignIn("lovable")}>
                <LovableMark />
                Continue with Lovable
              </Button>
            </div>
            <p className="mt-5 text-center text-sm text-muted-foreground">
              {mode === "sign-in" ? "New to VICTOR-X?" : "Already have an account?"}{" "}
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => { setMode(mode === "sign-in" ? "sign-up" : "sign-in"); setMessage(null); setError(null); }}>
                {mode === "sign-in" ? "Create account" : "Sign in"}
              </Button>
            </p>
            {message && <p role="status" className="mt-4 text-sm text-bull">{message}</p>}
            {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}