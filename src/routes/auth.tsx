import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { ArrowLeft, Check, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Loader2, Mail, MailCheck, MailWarning, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OtpInput } from "@/components/auth/OtpInput";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { loginWithAccountId } from "@/lib/account/account.functions";
import { completePasswordReset, completeRegistration, requestEmailOtp, revealAccountId, verifyEmailOtp } from "@/lib/account/otp-auth.functions";
import { isGmailAddress } from "@/lib/account/email";
import { isStrongPassword, passwordStrength } from "@/lib/account/password-strength";
import { rememberSessionChoice } from "@/lib/account/session-memory";
import { publishAppEvent } from "@/lib/events/bus";
import { DURATION, EASE, SPRING, errorNudge } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Sign In — Account ID Access" },
      { name: "description", content: "Sign in to VICTOR-X with your Account ID and password, or create an account verified by a one-time email code." },
      { property: "og:title", content: "VICTOR-X Sign In" },
      { property: "og:description", content: "Account ID and password access with one-time email codes for registration and recovery." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthRoute,
});

type Mode = "sign-in" | "sign-up" | "get-id" | "forgot-password";
type Step = "email" | "code" | "password" | "done";
type Purpose = "signup" | "account_id_recovery" | "password_reset";

const PURPOSE: Record<Exclude<Mode, "sign-in">, Purpose> = {
  "sign-up": "signup",
  "get-id": "account_id_recovery",
  "forgot-password": "password_reset",
};

const TITLES: Record<Mode, Record<Step, string>> = {
  "sign-in": { email: "Sign in", code: "Sign in", password: "Sign in", done: "Sign in" },
  "sign-up": { email: "Create account", code: "Verify your Gmail", password: "Create password", done: "Account ready" },
  "get-id": { email: "Get Account ID", code: "Verify your Gmail", password: "", done: "Your Account ID" },
  "forgot-password": { email: "Reset password", code: "Verify your Gmail", password: "New password", done: "Password updated" },
};

const SUBTITLES: Record<Mode, string> = {
  "sign-in": "Enter your VICTOR-X Account ID and password.",
  "sign-up": "Verify your Gmail with a one-time code, then choose a password.",
  "get-id": "Verify your registered Gmail to view your Account ID.",
  "forgot-password": "Verify your registered Gmail, then choose a new password.",
};

function emitAuth(key: string, type: string, title: string, state: "started" | "completed" | "failed" | "info", description?: string) {
  publishAppEvent({ key, type, category: "auth", source: "AuthenticationService", title, state, ...(description ? { description } : {}) });
}

function AuthRoute() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const shake = useAnimationControls();
  const loginFn = useServerFn(loginWithAccountId);
  const requestFn = useServerFn(requestEmailOtp);
  const verifyFn = useServerFn(verifyEmailOtp);
  const registerFn = useServerFn(completeRegistration);
  const revealFn = useServerFn(revealAccountId);
  const resetFn = useServerFn(completePasswordReset);

  const [mode, setMode] = useState<Mode>("sign-in");
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [accountId, setAccountId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [code, setCode] = useState("");
  const [codeLength, setCodeLength] = useState(6);
  const [token, setToken] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{ accountId?: string; welcome?: { status: string; error: string | null }; sessionsRevoked?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const checks = passwordStrength(password);
  const strongEnough = isStrongPassword(password) && password === confirmPassword;

  useEffect(() => {
    if (cooldown <= 0 && expiresIn <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown((value) => Math.max(0, value - 1));
      setExpiresIn((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown, expiresIn]);

  useEffect(() => {
    if (ready && user && mode === "sign-in" && !busy && !signedIn) void navigate({ to: "/", replace: true });
  }, [ready, user, mode, busy, signedIn, navigate]);

  const fail = (text: string) => {
    setError(text);
    if (!reduceMotion) void shake.start(errorNudge);
  };

  const changeMode = (next: Mode, keepAccountId = false) => {
    setMode(next);
    setStep("email");
    setError(null);
    setMessage(null);
    setCode("");
    setToken(null);
    setPassword("");
    setConfirmPassword("");
    setResult(null);
    setCopied(false);
    if (!keepAccountId) setAccountId("");
  };

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    emitAuth("auth.login", "auth.login.started", "Signing in", "started", "Checking Account ID and password");
    try {
      const session = await loginFn({ data: { accountId: accountId.trim().toUpperCase(), password } });
      rememberSessionChoice(remember);
      const { error: sessionError } = await supabase.auth.setSession({ access_token: session.accessToken, refresh_token: session.refreshToken });
      if (sessionError) throw new Error("The Account ID or password is incorrect.");
      setSignedIn(true);
      emitAuth("auth.login", "auth.login.succeeded", "Login successful", "completed", "Opening your dashboard");
      window.setTimeout(() => void navigate({ to: "/", replace: true }), reduceMotion ? 0 : 650);
    } catch (cause) {
      emitAuth("auth.login", "auth.login.failed", "Login failed", "failed", "Account ID or password incorrect");
      fail(cause instanceof Error && /incorrect|configured/.test(cause.message) ? cause.message : "The Account ID or password is incorrect.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (mode === "sign-in") return;
    const normalized = email.trim().toLowerCase();
    if (!isGmailAddress(normalized)) {
      fail("Enter a valid @gmail.com address.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    emitAuth("auth.otp", "auth.otp.requested", "Sending code", "started", "Delivering through the VICTOR-X Gmail sender");
    try {
      const response = await requestFn({ data: { email: normalized, purpose: PURPOSE[mode] } });
      setEmail(normalized);
      setCodeLength(response.codeLength);
      setCooldown(response.cooldownSeconds);
      if (!response.accepted) {
        emitAuth("auth.otp", "auth.otp.blocked", "Code not sent", "failed", response.message);
        fail(response.message);
        return;
      }
      setExpiresIn(response.expiresInSeconds);
      setCode("");
      setStep("code");
      setMessage(response.message);
      emitAuth("auth.otp", "auth.otp.accepted", "Code request accepted", "completed", "Check your Gmail inbox");
    } catch {
      emitAuth("auth.otp", "auth.otp.failed", "Code not sent", "failed");
      fail("A code could not be requested right now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string = code) => {
    if (mode === "sign-in" || busy) return;
    if (value.length !== codeLength) {
      fail(`Enter the ${codeLength}-digit code.`);
      return;
    }
    setBusy(true);
    setError(null);
    emitAuth("auth.verify", "auth.otp.verifying", "Verifying email", "started");
    try {
      const response = await verifyFn({ data: { email, purpose: PURPOSE[mode], code: value } });
      if (!response.verified) {
        emitAuth("auth.verify", "auth.otp.rejected", "Code not accepted", "failed");
        setCode("");
        fail(response.attemptsRemaining !== null && response.attemptsRemaining > 0 ? `${response.message} ${response.attemptsRemaining} attempts left.` : response.message);
        return;
      }
      emitAuth("auth.verify", "auth.otp.verified", "OTP verified", "completed", "Email ownership confirmed");
      setMessage(null);
      if (mode === "get-id") {
        const revealed = await revealFn({ data: { token: response.token } });
        setResult({ accountId: revealed.accountId });
        setStep("done");
        return;
      }
      setToken(response.token);
      setStep("password");
    } catch (cause) {
      emitAuth("auth.verify", "auth.otp.error", "Verification failed", "failed");
      fail(cause instanceof Error ? cause.message : "The code could not be verified.");
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !strongEnough) {
      fail("Meet every password requirement and confirm it.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === "sign-up") {
        emitAuth("auth.register", "auth.account.creating", "Creating account", "started", "Generating your Account ID");
        const response = await registerFn({ data: { token, password } });
        emitAuth("auth.register", "auth.account.created", "Account ID generated", "completed");
        publishAppEvent({
          key: "gmail.welcome",
          type: response.welcome.status === "SENT" ? "gmail.email.sent" : "gmail.email.failed",
          category: "gmail",
          source: "EmailAutomationService",
          title: response.welcome.status === "SENT" ? "Welcome email sent" : "Welcome email not sent",
          state: response.welcome.status === "SENT" ? "completed" : "failed",
          description: response.welcome.status === "SENT" ? "Gmail confirmed submission" : "Save your Account ID now",
        });
        setResult({ accountId: response.accountId, welcome: response.welcome });
        setAccountId(response.accountId);
      } else {
        emitAuth("auth.reset", "auth.password.updating", "Updating password", "started");
        const response = await resetFn({ data: { token, password } });
        emitAuth("auth.reset", "auth.password.updated", "Password updated", "completed", response.sessionsRevoked ? "Other sessions signed out" : undefined);
        setResult({ sessionsRevoked: response.sessionsRevoked });
      }
      setPassword("");
      setConfirmPassword("");
      setStep("done");
    } catch (cause) {
      emitAuth(mode === "sign-up" ? "auth.register" : "auth.reset", "auth.password.failed", mode === "sign-up" ? "Account not created" : "Password not updated", "failed");
      fail(cause instanceof Error ? cause.message : "That could not be completed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const copyAccountId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      publishAppEvent({ key: "auth.copy", type: "auth.account_id.copied", category: "auth", source: "AccountIdService", title: "Account ID copied", state: "completed" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      fail("Copy failed. Select the Account ID and copy it manually.");
    }
  };

  const panelMotion = reduceMotion
    ? {}
    : { initial: { opacity: 0, y: 12, filter: "blur(6px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, exit: { opacity: 0, y: -10, filter: "blur(6px)" }, transition: { duration: DURATION.slow, ease: EASE.out } };

  const passwordToggle = (
    <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-0.5" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((v) => !v)}>
      {showPassword ? <EyeOff /> : <Eye />}
    </Button>
  );

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-16">
      <div aria-hidden className="pointer-events-none absolute -top-48 left-1/2 h-96 w-[40rem] max-w-[140vw] -translate-x-1/2 rounded-full bg-primary/15 blur-3xl" />
      <motion.div className="relative w-full max-w-md" initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={SPRING.soft}>
      <motion.section
        animate={shake}
        className="glass relative w-full rounded-3xl border border-border p-6 shadow-2xl sm:p-8"
        aria-labelledby="auth-title"
      >
        {mode !== "sign-in" && step !== "done" && (
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-4" onClick={() => (step === "email" ? changeMode("sign-in") : setStep("email"))}>
            <ArrowLeft />
            Back
          </Button>
        )}
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary font-display text-base font-extrabold text-primary-foreground">V</span>
          <div>
            <p className="font-display text-sm font-bold tracking-tight">VICTOR-X</p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Secure access</p>
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={`${mode}-${step}`} {...panelMotion}>
            <h1 id="auth-title" className="mt-6 font-display text-2xl font-semibold tracking-tight">{TITLES[mode][step]}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {step === "code" ? `Enter the ${codeLength}-digit code sent to ${email}.` : step === "done" ? "" : SUBTITLES[mode]}
            </p>

            {mode === "sign-in" && (
              <form onSubmit={(e) => void signIn(e)} className="mt-6 space-y-4">
                <Field label="VICTOR-X Account ID" htmlFor="account-id">
                  <Input id="account-id" autoComplete="username" required value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="VX-XXXXXXXXXXXXXX" className="num font-mono uppercase transition-shadow focus-visible:shadow-[0_0_0_4px_var(--ring)]" />
                </Field>
                <Field label="Password" htmlFor="account-password">
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="account-password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9 pr-11 transition-shadow focus-visible:shadow-[0_0_0_4px_var(--ring)]" />
                    {passwordToggle}
                  </div>
                </Field>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} aria-label="Remember this browser" />
                  Keep me signed in on this browser
                </label>
                <Button type="submit" className="w-full" disabled={busy || signedIn}>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span key={signedIn ? "ok" : busy ? "busy" : "idle"} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: DURATION.fast }} className="flex items-center gap-2">
                      {signedIn ? <><CheckCircle2 className="size-4" />Signed in</> : busy ? <><Loader2 className="size-4 animate-spin" />Checking credentials</> : "Log in"}
                    </motion.span>
                  </AnimatePresence>
                </Button>
                <div className="flex flex-wrap justify-between gap-2 text-xs">
                  <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("forgot-password")}>Forgot password?</Button>
                  <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("get-id")}>Get Account ID</Button>
                </div>
              </form>
            )}

            {mode !== "sign-in" && step === "email" && (
              <form onSubmit={(e) => void sendCode(e)} className="mt-6 space-y-4">
                <Field label={mode === "sign-up" ? "Gmail address" : "Registered Gmail address"} htmlFor="otp-email">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="otp-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" placeholder="you@gmail.com" />
                  </div>
                </Field>
                <Button type="submit" className="w-full" disabled={busy || cooldown > 0}>
                  {busy ? <><Loader2 className="animate-spin" />Sending code</> : cooldown > 0 ? `Send code in ${cooldown}s` : "Send verification code"}
                </Button>
                <p className="text-[11px] text-muted-foreground">Codes are numeric, expire in minutes and are sent from the VICTOR-X Gmail sender. No sign-in links are used.</p>
              </form>
            )}

            {mode !== "sign-in" && step === "code" && (
              <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="mt-6 space-y-5">
                <OtpInput length={codeLength} value={code} onChange={setCode} disabled={busy} invalid={!!error} onComplete={(v) => void verify(v)} />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="num" aria-live="polite">{expiresIn > 0 ? `Expires in ${Math.floor(expiresIn / 60)}:${String(expiresIn % 60).padStart(2, "0")}` : "Code expired — request a new one"}</span>
                  <Button type="button" variant="link" size="sm" className="h-auto p-0" disabled={busy || cooldown > 0} onClick={() => void sendCode()}>
                    {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                  </Button>
                </div>
                <Button type="submit" className="w-full" disabled={busy || code.length !== codeLength}>
                  {busy ? <><Loader2 className="animate-spin" />Verifying</> : <><ShieldCheck />Verify code</>}
                </Button>
              </form>
            )}

            {step === "password" && (
              <form onSubmit={(e) => void submitPassword(e)} className="mt-6 space-y-4">
                <motion.p initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING.soft} className="flex items-center gap-2 rounded-xl border border-bull/30 bg-bull/10 px-3 py-2 text-xs text-bull">
                  <CheckCircle2 className="size-4" />{email} verified
                </motion.p>
                <Field label={mode === "sign-up" ? "Password" : "New password"} htmlFor="new-password">
                  <div className="relative">
                    <Input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pr-11" />
                    {passwordToggle}
                  </div>
                </Field>
                <StrengthMeter checks={checks} />
                <Field label="Confirm password" htmlFor="confirm-password">
                  <Input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} aria-invalid={confirmPassword.length > 0 && confirmPassword !== password} />
                </Field>
                {confirmPassword.length > 0 && confirmPassword !== password && <p className="text-xs text-destructive">Passwords don't match yet.</p>}
                <Button type="submit" className="w-full" disabled={busy || !strongEnough}>
                  {busy ? <><Loader2 className="animate-spin" />{mode === "sign-up" ? "Creating account" : "Saving password"}</> : mode === "sign-up" ? "Create account" : "Save new password"}
                </Button>
              </form>
            )}

            {step === "done" && (
              <div className="mt-4 space-y-5">
                <SuccessMark reduceMotion={!!reduceMotion} />
                {result?.accountId && (
                  <div className="rounded-2xl border border-border bg-background/60 p-4 text-center">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">VICTOR-X Account ID</p>
                    <p className="num mt-2 break-all font-mono text-xl font-semibold tracking-wide">{result.accountId}</p>
                    <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void copyAccountId(result.accountId ?? "")}>
                      {copied ? <><Check className="text-bull" />Copied</> : <><Copy />COPY ACCOUNT ID</>}
                    </Button>
                  </div>
                )}
                {mode === "sign-up" && result?.welcome && (
                  <p className={cn("flex items-start gap-2 rounded-xl border px-3 py-2 text-xs", result.welcome.status === "SENT" ? "border-bull/30 bg-bull/10 text-bull" : "border-warning/30 bg-warning/10 text-warning")} role="status">
                    {result.welcome.status === "SENT" ? <MailCheck className="mt-0.5 size-4 shrink-0" /> : <MailWarning className="mt-0.5 size-4 shrink-0" />}
                    {result.welcome.status === "SENT" ? `Welcome email sent to ${email} — Gmail accepted it for delivery.` : result.welcome.error ?? "The welcome email was not confirmed. Save your Account ID now."}
                  </p>
                )}
                {mode === "forgot-password" && (
                  <p className="text-sm text-muted-foreground">Your password was changed{result?.sessionsRevoked ? " and other sessions were signed out" : ""}. A confirmation was sent to your Gmail.</p>
                )}
                {mode === "get-id" && <p className="text-xs text-muted-foreground">Shown only after your email was verified. A notice was sent to your Gmail.</p>}
                <Button type="button" className="w-full" onClick={() => changeMode("sign-in", true)}>Continue to sign in</Button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {mode === "sign-in" && (
          <p className="mt-6 text-center text-sm text-muted-foreground">
            New to VICTOR-X? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => changeMode("sign-up")}>Create account</Button>
          </p>
        )}
        <AnimatePresence>
          {message && !error && (
            <motion.p key="msg" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status" className="mt-4 text-sm text-muted-foreground">{message}</motion.p>
          )}
          {error && (
            <motion.p key={error} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</motion.p>
          )}
        </AnimatePresence>
      </motion.section>
      </motion.div>
    </main>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function StrengthMeter({ checks }: { checks: ReturnType<typeof passwordStrength> }) {
  const items: Array<[keyof typeof checks, string]> = [["length", "12+ characters"], ["lowercase", "Lowercase"], ["uppercase", "Uppercase"], ["number", "Number"], ["symbol", "Symbol"]];
  const score = items.filter(([key]) => checks[key]).length;
  return (
    <div>
      <div className="flex gap-1" aria-hidden>
        {items.map(([key], i) => (
          <motion.span key={key} className="h-1 flex-1 rounded-full bg-muted" animate={{ backgroundColor: i < score ? (score >= 5 ? "var(--color-bull)" : score >= 3 ? "var(--color-warning)" : "var(--color-destructive)") : "var(--color-muted)" }} transition={{ duration: DURATION.base }} />
        ))}
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-muted-foreground">
        {items.map(([key, label]) => (
          <li key={key} className={cn("flex items-center gap-1.5 transition-colors", checks[key] && "text-foreground")}>
            {checks[key] ? <Check className="size-3 text-bull" /> : <span className="size-3 rounded-full border border-border" />}
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SuccessMark({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <div className="flex justify-center" aria-hidden>
      <motion.div initial={reduceMotion ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING.snappy} className="relative flex size-16 items-center justify-center rounded-full bg-bull/15">
        {!reduceMotion && <motion.span className="absolute inset-0 rounded-full border border-bull/40" initial={{ scale: 1, opacity: 0.8 }} animate={{ scale: 1.6, opacity: 0 }} transition={{ duration: 1.1, ease: EASE.out }} />}
        <svg viewBox="0 0 24 24" className="size-8 text-bull">
          <motion.path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" initial={reduceMotion ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.12, ease: EASE.out }} />
        </svg>
      </motion.div>
    </div>
  );
}
