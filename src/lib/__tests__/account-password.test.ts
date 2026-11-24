import { describe, expect, it } from "vitest";
import { isGmailAddress } from "../account/email";
import { isStrongPassword, passwordStrength } from "../account/password-strength";

describe("account password strength", () => {
  it("requires a long password with mixed case, a number, and a symbol", () => {
    expect(isStrongPassword("VictorX!2026Secure")).toBe(true);
    expect(passwordStrength("victorx2026")).toEqual({
      length: false,
      lowercase: true,
      uppercase: false,
      number: true,
      symbol: false,
    });
  });

  it("accepts Gmail addresses only for email-code registration", () => {
    expect(isGmailAddress("Victor.X+research@gmail.com")).toBe(true);
    expect(isGmailAddress("victor@example.com")).toBe(false);
    expect(isGmailAddress("victor@gmail.com.example.org")).toBe(false);
  });
});