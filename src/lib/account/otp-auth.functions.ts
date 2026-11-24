/**
 * AuthenticationService: OTP-verified registration, Account ID recovery and password reset.
 * Codes are delivered through the connected Gmail sender and stored only as HMAC hashes.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { isStrongPassword } from "@/lib/account/password-strength";
import {
  checkOtpChallenge,
  decideOtpRequest,
  generateOtp,
  hmacHex,
  isOtpFormat,
  otpHashMessage,
  resolveOtpConfig,
  tokenHashMessage,
  type OtpPurpose,
} from "@/lib/email/otp";

const purposeSchema = z.enum(["signup", "account_id_recovery", "password_reset"]);
const emailSchema = z.string().trim().toLowerCase().email().max(254).regex(/^[^\s@]+@gmail\.com$/i, "Use a Gmail address.");
const GENERIC_SENT = "If this email can receive a code, a code is on its way. Check your inbox and spam folder.";
const GENERIC_INVALID = "That code is invalid or expired. Check it or request a new code.";

function config() {
  return resolveOtpConfig();
}

function pepper(): string {
  const value = process.env["EMAIL_OTP_PEPPER"];
  if (!value) throw new Error("Email verification is not configured.");
  return value;
}

function randomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

function randomToken(): string {
  return btoa(String.fromCharCode(...randomBytes(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function requesterHash(): Promise<string | null> {
  const ip = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  return ip ? hmacHex(pepper(), `requester:v1:${ip}`) : null;
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  const db = await admin();
  const { data, error } = await db.rpc("find_auth_user_id_by_email", { p_email: email });
  if (error) throw new Error("Account lookup is temporarily unavailable.");
  return (data as string | null) ?? null;
}

async function accountIdFor(userId: string): Promise<string | null> {
  const db = await admin();
  const { data } = await db.from("profiles").select("account_id").eq("user_id", userId).maybeSingle();
  return data?.account_id ?? null;
}

export const requestEmailOtp = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ email: emailSchema, purpose: purposeSchema }).parse(value))
  .handler(async ({ data }) => {
    const cfg = config();
    const db = await admin();
    const now = Date.now();
    const hourAgo = new Date(now - 60 * 60_000).toISOString();
    const requester = await requesterHash();
    const [byEmail, byRequester] = await Promise.all([
      db.from("email_otp_challenges").select("created_at").eq("email", data.email).eq("purpose", data.purpose).gte("created_at", hourAgo),
      requester
        ? db.from("email_otp_challenges").select("created_at").eq("requester_hash", requester).gte("created_at", hourAgo)
        : Promise.resolve({ data: [] as { created_at: string }[], error: null }),
    ]);
    if (byEmail.error || byRequester.error) throw new Error("Verification is temporarily unavailable. Please try again.");
    const decision = decideOtpRequest({
      now,
      config: cfg,
      emailChallenges: (byEmail.data ?? []).map((row) => ({ createdAt: Date.parse(row.created_at) })),
      requesterChallenges: (byRequester.data ?? []).map((row) => ({ createdAt: Date.parse(row.created_at) })),
    });
    if (!decision.allowed) {
      return {
        accepted: false as const,
        retryAfterSeconds: Math.ceil(decision.retryAfterMs / 1000),
        message: decision.reason === "cooldown" ? "Please wait before requesting another code." : "Too many code requests. Please try again later.",
        codeLength: cfg.length,
        expiresInSeconds: 0,
        cooldownSeconds: Math.ceil(decision.retryAfterMs / 1000),
        delivery: null,
      };
    }

    const existingUserId = await findUserIdByEmail(data.email);
    // Signup sends a code only to unregistered emails; recovery/reset only to registered ones.
    const deliverable = data.purpose === "signup" ? existingUserId === null : existingUserId !== null;
    const code = generateOtp(cfg.length, randomBytes);
    const codeHash = deliverable ? await hmacHex(pepper(), otpHashMessage(data.purpose, data.email, code)) : null;

    await db.from("email_otp_challenges").update({ invalidated_at: new Date(now).toISOString() }).eq("email", data.email).eq("purpose", data.purpose).is("consumed_at", null).is("invalidated_at", null);
    const inserted = await db
      .from("email_otp_challenges")
      .insert({ email: data.email, purpose: data.purpose, code_hash: codeHash, deliverable, requester_hash: requester, max_attempts: cfg.maxAttempts, expires_at: new Date(now + cfg.expiryMs).toISOString() })
      .select("id")
      .single();
    if (inserted.error || !inserted.data) throw new Error("Verification is temporarily unavailable. Please try again.");

    const { sendAutomatedEmail, istTimestamp } = await import("@/lib/email/automation.server");
    let delivery: { status: string; error: string | null } | null = null;
    if (deliverable) {
      const result = await sendAutomatedEmail({
        eventType: data.purpose === "password_reset" ? "password_reset.otp_requested" : "registration.otp_requested",
        template: data.purpose === "password_reset" ? "password_reset_otp" : "otp_verification",
        to: data.email,
        userId: existingUserId,
        idempotencyKey: `otp:${inserted.data.id}`,
        params: { expiresMinutes: Math.round(cfg.expiryMs / 60_000) },
        secretParams: { code },
      });
      delivery = { status: result.status, error: result.status === "FAILED" ? "Gmail could not send the code. Please try again shortly." : null };
      if (result.status === "FAILED") {
        await db.from("email_otp_challenges").update({ invalidated_at: new Date().toISOString() }).eq("id", inserted.data.id);
        return { accepted: false as const, retryAfterSeconds: 0, message: "The code email could not be sent through Gmail. Please try again shortly.", codeLength: cfg.length, expiresInSeconds: 0, cooldownSeconds: 0, delivery };
      }
    } else if (data.purpose === "signup" && existingUserId) {
      // Tell the real owner, without revealing registration status to the requester.
      await sendAutomatedEmail({
        eventType: "security.event",
        template: "security_alert",
        to: data.email,
        userId: existingUserId,
        idempotencyKey: `signup-existing:${existingUserId}:${Math.floor(now / (60 * 60_000))}`,
        params: { headline: "Registration attempt", message: "Someone tried to create a new VICTOR-X account with this email. Your existing account was not changed. Use Get Account ID on the sign-in page if you need your Account ID.", occurredAtIst: istTimestamp(now) },
      });
    }
    return {
      accepted: true as const,
      retryAfterSeconds: Math.ceil(cfg.resendCooldownMs / 1000),
      message: GENERIC_SENT,
      codeLength: cfg.length,
      expiresInSeconds: Math.round(cfg.expiryMs / 1000),
      cooldownSeconds: Math.ceil(cfg.resendCooldownMs / 1000),
      // Status is revealed only as "accepted" so it can't be used to probe registration.
      delivery: null,
    };
  });

export const verifyEmailOtp = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ email: emailSchema, purpose: purposeSchema, code: z.string().trim().max(6) }).parse(value))
  .handler(async ({ data }) => {
    const cfg = config();
    if (!isOtpFormat(data.code, cfg.length)) return { verified: false as const, message: `Enter the ${cfg.length}-digit code.`, attemptsRemaining: null };
    const db = await admin();
    const { data: challenge } = await db
      .from("email_otp_challenges")
      .select("*")
      .eq("email", data.email)
      .eq("purpose", data.purpose)
      .is("consumed_at", null)
      .is("invalidated_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const now = Date.now();
    if (!challenge) return { verified: false as const, message: GENERIC_INVALID, attemptsRemaining: null };
    // Count the attempt first (optimistic concurrency on the attempts value).
    const bumped = await db
      .from("email_otp_challenges")
      .update({ attempts: challenge.attempts + 1 })
      .eq("id", challenge.id)
      .eq("attempts", challenge.attempts)
      .select("id")
      .maybeSingle();
    if (!bumped.data) return { verified: false as const, message: GENERIC_INVALID, attemptsRemaining: null };
    const candidateHash = await hmacHex(pepper(), otpHashMessage(data.purpose as OtpPurpose, data.email, data.code));
    const check = checkOtpChallenge({
      now,
      challenge: { expiresAt: Date.parse(challenge.expires_at), attempts: challenge.attempts, maxAttempts: challenge.max_attempts, codeHash: challenge.code_hash },
      candidateHash,
    });
    if (!check.ok) {
      const message = check.reason === "locked" ? "Too many incorrect attempts. Request a new code." : check.reason === "expired" ? "That code has expired. Request a new code." : GENERIC_INVALID;
      return { verified: false as const, message, attemptsRemaining: check.reason === "mismatch" ? check.attemptsRemaining : 0 };
    }
    const consumed = await db.from("email_otp_challenges").update({ consumed_at: new Date(now).toISOString() }).eq("id", challenge.id).is("consumed_at", null).select("id").maybeSingle();
    if (!consumed.data) return { verified: false as const, message: GENERIC_INVALID, attemptsRemaining: null };
    const token = randomToken();
    const tokenHash = await hmacHex(pepper(), tokenHashMessage(token));
    const saved = await db.from("email_verification_tokens").insert({ token_hash: tokenHash, email: data.email, purpose: data.purpose, expires_at: new Date(now + cfg.verificationTokenTtlMs).toISOString() });
    if (saved.error) throw new Error("Verification could not be completed. Please try again.");
    return { verified: true as const, token, expiresInSeconds: Math.round(cfg.verificationTokenTtlMs / 1000), message: "Email verified.", attemptsRemaining: null };
  });

async function consumeToken(token: string, purpose: OtpPurpose): Promise<string> {
  const db = await admin();
  const tokenHash = await hmacHex(pepper(), tokenHashMessage(token));
  const { data, error } = await db.rpc("consume_email_verification_token", { p_token_hash: tokenHash, p_purpose: purpose });
  if (error || !data) throw new Error("Your email verification expired. Verify your email again.");
  return data as string;
}

const tokenSchema = z.string().min(20).max(200);
const passwordSchema = z.string().min(12).max(256).refine(isStrongPassword, "Password does not meet the strength requirements.");

export const completeRegistration = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ token: tokenSchema, password: passwordSchema }).parse(value))
  .handler(async ({ data }) => {
    const email = await consumeToken(data.token, "signup");
    const db = await admin();
    const created = await db.auth.admin.createUser({ email, password: data.password, email_confirm: true });
    if (created.error || !created.data.user) {
      const exists = /already|registered|exists/i.test(created.error?.message ?? "");
      throw new Error(exists ? "An account already exists for this email. Use Get Account ID or Forgot Password." : "Your account could not be created. Please try again.");
    }
    const userId = created.data.user.id;
    const accountId = await accountIdFor(userId);
    if (!accountId) throw new Error("Your account was created, but its Account ID could not be read. Use Get Account ID to retrieve it.");
    const { sendAutomatedEmail } = await import("@/lib/email/automation.server");
    const welcome = await sendAutomatedEmail({
      eventType: "registration.completed",
      template: "welcome",
      to: email,
      userId,
      idempotencyKey: `welcome:${userId}`,
      params: { email, accountId },
    });
    return { accountId, email, welcome: { status: welcome.status, outboxId: welcome.outboxId, error: welcome.status === "FAILED" ? "Gmail did not confirm the welcome email. Your Account ID is shown here — save it now." : null } };
  });

export const revealAccountId = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ token: tokenSchema }).parse(value))
  .handler(async ({ data }) => {
    const email = await consumeToken(data.token, "account_id_recovery");
    const userId = await findUserIdByEmail(email);
    const accountId = userId ? await accountIdFor(userId) : null;
    if (!userId || !accountId) throw new Error("No Account ID is available for this email.");
    const { sendAutomatedEmail, istTimestamp } = await import("@/lib/email/automation.server");
    const notice = await sendAutomatedEmail({
      eventType: "account_id.recovered",
      template: "account_id_recovery",
      to: email,
      userId,
      idempotencyKey: `account-id-recovery:${userId}:${Date.now()}`,
      params: { email, accountId, occurredAtIst: istTimestamp() },
    });
    return { accountId, notice: { status: notice.status } };
  });

function passwordClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Sign-in is not configured.");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export const completePasswordReset = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ token: tokenSchema, password: passwordSchema }).parse(value))
  .handler(async ({ data }) => {
    const email = await consumeToken(data.token, "password_reset");
    const userId = await findUserIdByEmail(email);
    if (!userId) throw new Error("Your password could not be reset. Request a new code.");
    const db = await admin();
    const updated = await db.auth.admin.updateUserById(userId, { password: data.password });
    if (updated.error) throw new Error("Your new password could not be saved. Please try again.");
    // Revoke every existing session: sign in once with the new password, then sign out globally.
    let sessionsRevoked = false;
    try {
      const signIn = await passwordClient().auth.signInWithPassword({ email, password: data.password });
      if (signIn.data.session) {
        const out = await db.auth.admin.signOut(signIn.data.session.access_token, "global");
        sessionsRevoked = !out.error;
      }
    } catch {
      sessionsRevoked = false;
    }
    const accountId = await accountIdFor(userId);
    const { sendAutomatedEmail, istTimestamp } = await import("@/lib/email/automation.server");
    const notice = await sendAutomatedEmail({
      eventType: "password.changed",
      template: "password_changed",
      to: email,
      userId,
      idempotencyKey: `password-changed:${userId}:${Date.now()}`,
      params: { ...(accountId ? { accountId } : {}), occurredAtIst: istTimestamp(), detailRows: [["Other sessions", sessionsRevoked ? "Signed out" : "Could not be confirmed"]] },
    });
    return { ok: true, sessionsRevoked, notice: { status: notice.status } };
  });
