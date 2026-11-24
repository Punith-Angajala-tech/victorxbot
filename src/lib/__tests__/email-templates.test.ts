import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATE_VERSIONS, renderEmail, type EmailTemplateKey } from "@/lib/email/templates";
import { buildMimeMessage } from "@/lib/email/mime";

describe("email templates", () => {
  it("welcome email contains the email and Account ID but never a password field", () => {
    const email = renderEmail("welcome", { email: "user@gmail.com", accountId: "VX-0123456789ABCD" });
    expect(email.html).toContain("VX-0123456789ABCD");
    expect(email.text).toContain("user@gmail.com");
    expect(email.text.toLowerCase()).not.toMatch(/password:\s/);
  });

  it("escapes HTML in parameters", () => {
    const email = renderEmail("security_alert", { headline: "x", message: "<script>alert(1)</script>" });
    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("refuses OTP templates without a 4–6 digit numeric code", () => {
    expect(() => renderEmail("otp_verification", {})).toThrow();
    expect(() => renderEmail("otp_verification", { code: "12ab56" })).toThrow();
    expect(renderEmail("otp_verification", { code: "482913" }).text).toContain("482913");
  });

  it("every template is versioned", () => {
    for (const key of Object.keys(EMAIL_TEMPLATE_VERSIONS) as EmailTemplateKey[]) expect(EMAIL_TEMPLATE_VERSIONS[key]).toBeGreaterThan(0);
  });

  it("MIME message carries both plain-text and HTML parts and rejects header injection", () => {
    const raw = buildMimeMessage({ from: { name: "VICTOR-X", address: "s@gmail.com" }, to: "u@gmail.com", subject: "Hello", text: "t", html: "<p>h</p>", boundary: "b1" });
    expect(raw).toContain("Content-Type: text/plain");
    expect(raw).toContain("Content-Type: text/html");
    expect(() => buildMimeMessage({ from: { name: "V", address: "s@gmail.com" }, to: "u@gmail.com\r\nBcc: x@y.z", subject: "s", text: "t", html: "h" })).toThrow();
  });
});
