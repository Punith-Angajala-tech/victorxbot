import { describe, expect, it } from "vitest";
import { isSenderAccount } from "@/lib/email/admin";

describe("email administrator", () => {
  it("is only the account whose email is the Gmail sender address", () => {
    expect(isSenderAccount("Sender@Gmail.com", "sender@gmail.com")).toBe(true);
    expect(isSenderAccount("sender+alias@gmail.com", "sender@gmail.com")).toBe(false);
    expect(isSenderAccount("other@gmail.com", "sender@gmail.com")).toBe(false);
    expect(isSenderAccount("sender@gmail.com", null)).toBe(false);
  });
});
