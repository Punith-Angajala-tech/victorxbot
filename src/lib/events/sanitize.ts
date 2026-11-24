/**
 * Event text is shown on screen, so it must never carry secrets. Redacts one-time codes,
 * bearer/JWT-like tokens, long opaque strings and password fields, and bounds length.
 */
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const OPAQUE = /\b[A-Za-z0-9_-]{32,}\b/g;
const CODE = /(?<![\w.,-])\d{4,8}(?![\w.,])/g;
const SECRET_FIELD = /\b(password|passcode|otp|token|secret|api[_ -]?key)\s*[:=]\s*\S+/gi;

export function sanitizeEventText(text: string, maxLength = 160): string {
  const cleaned = text
    .replace(JWT, "[redacted]")
    .replace(SECRET_FIELD, (_m, field: string) => `${field}: [redacted]`)
    .replace(OPAQUE, "[redacted]")
    .replace(CODE, (match) => (/^(19|20)\d{2}$/.test(match) ? match : "[redacted]"))
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
