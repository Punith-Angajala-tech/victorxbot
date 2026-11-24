import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { getAccountBootstrap, getOwnAccountIdAfterOtp, loginWithAccountId, requestPasswordResetForAccountId } from "@/lib/account/account.functions";
import { isGmailAddress } from "@/lib/account/email";
import { isStrongPassword, passwordStrength } from "@/lib/account/password-strength";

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
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const loginFn = useServerFn(loginWithAccountId);
  const bootstrapFn = useServerFn(getAccountBootstrap);
  const getIdFn = useServerFn(getOwnAccountIdAfterOtp);
  const resetFn = useServerFn(requestPasswordResetForAccountId);
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "get-id" | "forgot-password">("sign-in");
  const [step, setStep] = useState<"email" | "code" | "complete">("email");
  const [email, setEmail] = useState("");
  const [accountId, setAccountId] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [registrationAccountId, setRegistrationAccountId] = useState<string | null>(null);
  const [retrievedAccountId, setRetrievedAccountId] = useState<string | null>(null);
  const passwordChecks = passwordStrength(password);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!user || mode !== "sign-in" || busy) return;
    let active = true;
    void bootstrapFn().then((result) => {
      if (!active) return;
      void navigate({ to: result.accountSetupComplete ? "/" : "/account", replace: true });
    }).catch(() => {
      if (active) setError("Your account is signed in, but setup status could not be checked.");
    });
    return () => { active = false; };
  }, [user, mode, busy, bootstrapFn, navigate]);

  const changeMode = (next: typeof mode) => {
    setMode(next);
    setStep("email");
    setError(null);
    setMessage(null);
    setOtp("");
    setPassword("");
    setConfirmPassword("");
    setRegistrationAccountId(null);
    setRetrievedAccountId(null);
  };

  const requestCode = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!isGmailAddress(normalizedEmail)) {
      setError("Enter a valid @gmail.com address.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode === "sign-up") {
        if (!isStrongPassword(password)) throw new Error("Meet each password strength requirement before continuing.");
        if (password !== confirmPassword) throw new Error("The password confirmation does not match.");
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw new Error("Account confirmation could not be requested. If you already have an account, use sign-in or password reset.");
        setEmail(normalizedEmail);
        setCooldown(60);
        if (data.session) {
          const result = await getIdFn();
          setRegistrationAccountId(result.accountId);
          setStep("complete");
          setMessage("Email verified. Keep your VICTOR-X Account ID safe.");
        } else {
          setStep("code");
          setMessage("A confirmation code request was accepted. Check your email and spam folder.");
        }
      } else {
        const { error: sendError } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { shouldCreateUser: false },
        });
        if (sendError) throw new Error("The verification code could not be requested. Check the email sign-in setup and try again.");
        setEmail(normalizedEmail);
        setStep("code");
        setCooldown(60);
        setMessage("If an account matches, a verification code request has been accepted.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The verification code could not be requested.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestCode();
  };

  const resendCode = async () => {
    if (mode !== "sign-up") {
      await requestCode();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email,
        options: { emailRedirectTo: window.location.origin },
      });
      if (resendError) throw new Error("Another confirmation code could not be requested. Check the email setup and try again.");
      setCooldown(60);
      setMessage("A new confirmation code request was accepted. Check your email and spam folder.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Another confirmation code could not be requested.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({ email, token: otp, type: mode === "sign-up" ? "signup" : "email" });
      if (verifyError || !data.session) throw new Error("That code is invalid or expired. Request a new code and try again.");
      if (mode === "sign-up") {
        const result = await getIdFn();
        setRegistrationAccountId(result.accountId);
        setStep("complete");
        setMessage("Email verified. Keep your VICTOR-X Account ID safe.");
      } else {
        const result = await getIdFn();
        setRetrievedAccountId(result.accountId);
        await signOut();
        setMessage("Your email ownership was verified. Your Account ID is shown below.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The code could not be verified.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const session = await loginFn({ data: { accountId: accountId.trim().toUpperCase(), password } });
      const { error: sessionError } = await supabase.auth.setSession({ access_token: session.accessToken, refresh_token: session.refreshToken });
      if (sessionError) throw new Error("The Account ID or password is incorrect.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The Account ID or password is incorrect.");
    } finally {
      setBusy(false);
    }
  };

  const requestReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await resetFn({ data: { accountId: accountId.trim().toUpperCase() } });
      if (!result.ok) throw new Error("Password reset email is unavailable. Check the hosted auth email configuration.");
      setMessage("If the Account ID exists, a reset request was accepted. Check the registered Gmail inbox and spam folder.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The password reset request could not be completed.");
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
      if (!result.redirected) setMessage("Sign-in accepted. Your account setup will open next.");
    } catch (cause) {
      setError("Sign-in could not be completed. Try again or use your Account ID.");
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
        <p className="text-xs font-semibold uppercase text-muted-foreground">VICTOR-X</p>
        <h1 id="auth-title" className="mt-2 text-2xl font-semibold">
          {mode === "sign-up" ? step === "complete" ? "Account ready" : step === "code" ? "Confirm email" : "Create account" : mode === "get-id" ? "Get Account ID" : mode === "forgot-password" ? "Reset password" : "Sign in"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{mode === "sign-in" ? "Use your VICTOR-X Account ID and password." : mode === "sign-up" ? "Create a password, then verify your Gmail address with a one-time code." : mode === "get-id" ? "Verify the registered email before showing its Account ID." : "Request a reset for the email linked to your Account ID."}</p>

        {mode === "sign-in" && (
          <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="account-id">VICTOR-X Account ID</Label>
              <Input id="account-id" autoComplete="username" required value={accountId} onChange={(event) => setAccountId(event.target.value)} placeholder="VX-…" className="num font-mono uppercase" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-password">Password</Label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="account-password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="pl-9 pr-11" />
                <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-0.5" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff /> : <Eye />}</Button>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Your session is kept by the secure sign-in service on this browser until you sign out or it expires.</p>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Checking credentials…" : "Sign in"}</Button>
          </form>
        )}

        {(mode === "sign-up" && step === "email" || mode === "get-id" && !retrievedAccountId) && (
          <form onSubmit={(event) => void sendCode(event)} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="verification-email">Gmail address</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="verification-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="pl-9" />
              </div>
            </div>
            {mode === "sign-up" && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="new-password">Password</Label>
                  <div className="relative">
                    <Input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="pr-11" />
                    <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-0.5" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff /> : <Eye />}</Button>
                  </div>
                  <ul className="grid grid-cols-2 gap-1 text-[10px] text-muted-foreground">
                    {Object.entries({ length: "12+ characters", lowercase: "Lowercase", uppercase: "Uppercase", number: "Number", symbol: "Symbol" }).map(([key, label]) => (
                      <li key={key} className="flex items-center gap-1.5">{passwordChecks[key as keyof typeof passwordChecks] ? <Check className="size-3 text-bull" /> : <span className="size-3 rounded-full border border-border" />}{label}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm password</Label>
                  <Input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
                </div>
              </>
            )}
            <Button type="submit" className="w-full" disabled={busy || (mode === "sign-up" && (!isStrongPassword(password) || password !== confirmPassword))}>{busy ? "Requesting code…" : mode === "sign-up" ? "Create account and send code" : "Send six-digit code"}</Button>
          </form>
        )}

        {(mode === "sign-up" && step === "code" || mode === "get-id" && step === "code" && !retrievedAccountId) && (
          <form onSubmit={(event) => void verifyCode(event)} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email-code">Six-digit email code</Label>
              <Input id="email-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} className="num text-center font-mono" />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Verifying…" : "Verify code"}</Button>
            <Button type="button" variant="ghost" className="w-full" disabled={busy || cooldown > 0} onClick={() => void resendCode()}>
              {cooldown > 0 ? `Request another code in ${cooldown}s` : "Resend code"}
            </Button>
          </form>
        )}

        {mode === "sign-up" && step === "complete" && registrationAccountId && (
          <section className="mt-6 space-y-4 border-y border-border py-5">
            <div>
              <p className="text-[10px] uppercase text-muted-foreground">Your VICTOR-X Account ID</p>
              <p className="num mt-2 break-all font-mono text-xl font-semibold">{registrationAccountId}</p>
            </div>
            <p className="text-xs text-warning">Welcome email was not sent: a verified app email sender is not configured. Save your Account ID now.</p>
            <Button asChild className="w-full"><Link to="/account">Continue to account setup</Link></Button>
          </section>
        )}

        {mode === "get-id" && retrievedAccountId && (
          <section className="mt-6 space-y-3 border-y border-border py-5">
            <p className="text-[10px] uppercase text-muted-foreground">Verified Account ID</p>
            <p className="num break-all font-mono text-xl font-semibold">{retrievedAccountId}</p>
            <p className="text-xs text-muted-foreground">The ID is displayed only after email ownership is verified.</p>
          </section>
        )}

        {mode === "forgot-password" && (
          <form onSubmit={(event) => void requestReset(event)} className="mt-6 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-account-id">VICTOR-X Account ID</Label>
              <Input id="reset-account-id" autoComplete="username" required value={accountId} onChange={(event) => setAccountId(event.target.value)} placeholder="VX-…" className="num font-mono uppercase" />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Requesting reset…" : "Request password reset"}</Button>
          </form>
        )}

        {mode === "sign-in" && (
          <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs">
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("forgot-password")}>Forgot password?</Button>
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("get-id")}>Get Account ID</Button>
          </div>
        )}

        {mode === "sign-in" && (
          <>
            <div className="my-5 flex items-center gap-3 text-[10px] uppercase text-muted-foreground"><span className="h-px flex-1 bg-border" />Or continue with<span className="h-px flex-1 bg-border" /></div>
            <div className="space-y-2">
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void socialSignIn("google")}><GoogleMark />Continue with Google</Button>
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void socialSignIn("lovable")}><LovableMark />Continue with Lovable</Button>
            </div>
          </>
        )}

        {(mode === "get-id" || mode === "forgot-password") && <Button type="button" variant="ghost" className="mt-4 w-full" onClick={() => changeMode("sign-in")}>Back to sign in</Button>}
        {mode === "sign-in" && <p className="mt-5 text-center text-sm text-muted-foreground">New to VICTOR-X? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("sign-up")}>Create account</Button></p>}
        {mode === "sign-up" && step !== "complete" && <p className="mt-5 text-center text-sm text-muted-foreground">Already have an account? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("sign-in")}>Sign in</Button></p>}
        {message && <p role="status" className="mt-4 text-sm text-bull">{message}</p>}
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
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