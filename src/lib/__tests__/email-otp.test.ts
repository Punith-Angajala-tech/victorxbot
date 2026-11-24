import { describe, expect, it } from "vitest";
import { DEFAULT_OTP_CONFIG, checkOtpChallenge, decideOtpRequest, generateOtp, hmacHex, otpHashMessage, resolveOtpConfig } from "@/lib/email/otp";

const cfg = DEFAULT_OTP_CONFIG;
const random = (n: number) => {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
};

describe("OTP rules", () => {
  it("defaults to a six-digit code that expires after five minutes with a 60 s resend cooldown", () => {
    expect(cfg.length).toBe(6);
    expect(cfg.expiryMs).toBe(5 * 60_000);
    expect(cfg.resendCooldownMs).toBe(60_000);
    expect(generateOtp(6, random)).toMatch(/^\d{6}$/);
  });

  it("allows only 4–6 digit codes", () => {
    expect(resolveOtpConfig({ length: 4 }).length).toBe(4);
    expect(() => resolveOtpConfig({ length: 3 })).toThrow();
    expect(() => resolveOtpConfig({ length: 7 })).toThrow();
  });

  it("blocks a resend inside the 60 s cooldown", () => {
    const now = 1_000_000;
    const decision = decideOtpRequest({ now, config: cfg, emailChallenges: [{ createdAt: now - 30_000 }], requesterChallenges: [] });
    expect(decision).toEqual({ allowed: false, reason: "cooldown", retryAfterMs: 30_000 });
  });

  it("rate-limits an email to 5 codes per hour", () => {
    const now = 10_000_000;
    const emailChallenges = [1, 2, 3, 4, 5].map((i) => ({ createdAt: now - i * 120_000 }));
    expect(decideOtpRequest({ now, config: cfg, emailChallenges, requesterChallenges: [] })).toMatchObject({ allowed: false, reason: "email_limit" });
  });

  it("rejects expired codes, locks after max attempts and accepts only the matching hash", async () => {
    const hash = await hmacHex("pepper", otpHashMessage("signup", "a@gmail.com", "123456"));
    const wrong = await hmacHex("pepper", otpHashMessage("signup", "a@gmail.com", "654321"));
    const base = { expiresAt: 2_000, attempts: 0, maxAttempts: 5, codeHash: hash };
    expect(checkOtpChallenge({ now: 2_000, challenge: base, candidateHash: hash })).toMatchObject({ ok: false, reason: "expired" });
    expect(checkOtpChallenge({ now: 1_000, challenge: { ...base, attempts: 5 }, candidateHash: hash })).toMatchObject({ ok: false, reason: "locked" });
    expect(checkOtpChallenge({ now: 1_000, challenge: base, candidateHash: wrong })).toEqual({ ok: false, reason: "mismatch", attemptsRemaining: 4 });
    expect(checkOtpChallenge({ now: 1_000, challenge: base, candidateHash: hash })).toEqual({ ok: true });
  });

  it("binds the stored hash to purpose and email, so a signup code cannot reset a password", async () => {
    const signup = await hmacHex("pepper", otpHashMessage("signup", "a@gmail.com", "123456"));
    const reset = await hmacHex("pepper", otpHashMessage("password_reset", "a@gmail.com", "123456"));
    expect(signup).not.toBe(reset);
    expect(signup).not.toContain("123456");
  });
});
