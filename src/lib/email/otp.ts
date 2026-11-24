/** OTPVerificationService rules (pure). Codes are numeric, single-use and stored only as HMAC hashes. */
export type OtpPurpose = "signup" | "account_id_recovery" | "password_reset";

export interface OtpConfig {
  length: number;
  expiryMs: number;
  resendCooldownMs: number;
  maxAttempts: number;
  maxPerEmailPerHour: number;
  maxPerRequesterPerHour: number;
  verificationTokenTtlMs: number;
}

export const DEFAULT_OTP_CONFIG: OtpConfig = {
  length: 6,
  expiryMs: 5 * 60_000,
  resendCooldownMs: 60_000,
  maxAttempts: 5,
  maxPerEmailPerHour: 5,
  maxPerRequesterPerHour: 20,
  verificationTokenTtlMs: 10 * 60_000,
};

export function resolveOtpConfig(overrides: Partial<OtpConfig> = {}): OtpConfig {
  const config = { ...DEFAULT_OTP_CONFIG, ...overrides };
  if (!Number.isInteger(config.length) || config.length < 4 || config.length > 6) {
    throw new Error("OTP length must be between 4 and 6 digits.");
  }
  if (config.expiryMs < 60_000 || config.expiryMs > 30 * 60_000) throw new Error("OTP expiry must be 1–30 minutes.");
  if (config.maxAttempts < 1 || config.maxAttempts > 10) throw new Error("OTP attempts must be 1–10.");
  return config;
}

/** Uniform numeric code from random bytes (rejection sampling avoids modulo bias). */
export function generateOtp(length: number, random: (n: number) => Uint8Array): string {
  let code = "";
  while (code.length < length) {
    for (const byte of random(length * 2)) {
      if (byte < 250 && code.length < length) code += String(byte % 10);
    }
  }
  return code;
}

export function isOtpFormat(code: string, length: number): boolean {
  return new RegExp(`^\\d{${length}}$`).test(code);
}

export interface RecentChallenge {
  createdAt: number;
}

export type OtpRequestDecision =
  | { allowed: true }
  | { allowed: false; reason: "cooldown" | "email_limit" | "requester_limit"; retryAfterMs: number };

export function decideOtpRequest(input: {
  now: number;
  config: OtpConfig;
  emailChallenges: RecentChallenge[];
  requesterChallenges: RecentChallenge[];
}): OtpRequestDecision {
  const hour = 60 * 60_000;
  const latest = input.emailChallenges.reduce((max, c) => Math.max(max, c.createdAt), 0);
  if (latest && input.now - latest < input.config.resendCooldownMs) {
    return { allowed: false, reason: "cooldown", retryAfterMs: input.config.resendCooldownMs - (input.now - latest) };
  }
  const emailHour = input.emailChallenges.filter((c) => input.now - c.createdAt < hour).sort((a, b) => a.createdAt - b.createdAt);
  if (emailHour.length >= input.config.maxPerEmailPerHour) {
    return { allowed: false, reason: "email_limit", retryAfterMs: hour - (input.now - (emailHour[0]?.createdAt ?? input.now)) };
  }
  const requesterHour = input.requesterChallenges.filter((c) => input.now - c.createdAt < hour).sort((a, b) => a.createdAt - b.createdAt);
  if (requesterHour.length >= input.config.maxPerRequesterPerHour) {
    return { allowed: false, reason: "requester_limit", retryAfterMs: hour - (input.now - (requesterHour[0]?.createdAt ?? input.now)) };
  }
  return { allowed: true };
}

export type OtpCheck =
  | { ok: true }
  | { ok: false; reason: "missing" | "expired" | "locked" | "mismatch"; attemptsRemaining: number };

export function checkOtpChallenge(input: {
  now: number;
  challenge: { expiresAt: number; attempts: number; maxAttempts: number; codeHash: string | null } | null;
  candidateHash: string;
}): OtpCheck {
  const c = input.challenge;
  if (!c || !c.codeHash) return { ok: false, reason: "missing", attemptsRemaining: 0 };
  if (input.now >= c.expiresAt) return { ok: false, reason: "expired", attemptsRemaining: 0 };
  if (c.attempts >= c.maxAttempts) return { ok: false, reason: "locked", attemptsRemaining: 0 };
  if (!timingSafeEqual(c.codeHash, input.candidateHash)) {
    return { ok: false, reason: "mismatch", attemptsRemaining: Math.max(0, c.maxAttempts - c.attempts - 1) };
  }
  return { ok: true };
}

export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** HMAC-SHA256 hex using Web Crypto (Workers and Node). */
export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function otpHashMessage(purpose: OtpPurpose, email: string, code: string): string {
  return `otp:v1:${purpose}:${email.toLowerCase()}:${code}`;
}

export function tokenHashMessage(token: string): string {
  return `verify:v1:${token}`;
}
