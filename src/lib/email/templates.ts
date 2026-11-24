/**
 * EmailTemplateService (pure): versioned VICTOR-X email templates with inline-CSS HTML
 * and a plain-text fallback. Never pass passwords or tokens in params; OTP codes are the
 * only secret ever rendered, and only into the OTP templates at send time.
 */
export type EmailTemplateKey =
  | "otp_verification"
  | "welcome"
  | "account_id_recovery"
  | "password_reset_otp"
  | "password_changed"
  | "wallet_update"
  | "settings_update"
  | "wallet_activity"
  | "signal_outcome"
  | "export_requested"
  | "export_completed"
  | "export_failed"
  | "security_alert";

export const EMAIL_TEMPLATE_VERSIONS: Record<EmailTemplateKey, number> = {
  otp_verification: 1,
  welcome: 1,
  account_id_recovery: 1,
  password_reset_otp: 1,
  password_changed: 1,
  wallet_update: 1,
  settings_update: 1,
  wallet_activity: 1,
  signal_outcome: 1,
  export_requested: 1,
  export_completed: 1,
  export_failed: 1,
  security_alert: 1,
};

export const EMAIL_TEMPLATE_LABELS: Record<EmailTemplateKey, string> = {
  otp_verification: "Email verification code",
  welcome: "Welcome with Account ID",
  account_id_recovery: "Account ID recovery",
  password_reset_otp: "Password reset code",
  password_changed: "Password changed",
  wallet_update: "Wallet configuration update",
  settings_update: "Account settings update",
  wallet_activity: "Simulated wallet activity",
  signal_outcome: "Signal outcome recorded",
  export_requested: "History export requested",
  export_completed: "History export completed",
  export_failed: "History export failed",
  security_alert: "Security alert",
};

export interface EmailParams {
  email?: string;
  accountId?: string;
  code?: string;
  expiresMinutes?: number;
  occurredAtIst?: string;
  detailRows?: Array<[string, string]>;
  headline?: string;
  message?: string;
  appUrl?: string;
}

export interface RenderedEmail {
  key: EmailTemplateKey;
  version: number;
  subject: string;
  html: string;
  text: string;
}

const C = {
  bg: "#09090B",
  card: "#121215",
  border: "#27272A",
  text: "#F4F4F5",
  muted: "#A1A1AA",
  titanium: "#D4D4D8",
  crimson: "#FF3B30",
  green: "#30D158",
  gold: "#D4AF37",
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface Body {
  subject: string;
  preheader: string;
  eyebrow: string;
  title: string;
  intro: string;
  code?: string;
  highlightLabel?: string;
  highlight?: string;
  rows?: Array<[string, string]>;
  steps?: string[];
  note?: string;
  tone?: "crimson" | "green" | "gold";
}

function codeBlock(code: string): string {
  const digits = code
    .split("")
    .map(
      (d) =>
        `<td style="padding:0 3px"><div style="width:40px;height:52px;line-height:52px;text-align:center;border:1px solid ${C.border};border-radius:10px;background:${C.bg};color:${C.text};font:700 26px ${MONO}">${escapeHtml(d)}</div></td>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px auto"><tr>${digits}</tr></table>`;
}

function renderHtml(b: Body): string {
  const accent = b.tone === "green" ? C.green : b.tone === "gold" ? C.gold : C.crimson;
  const rows = (b.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:10px 0;border-top:1px solid ${C.border};color:${C.muted};font:13px ${FONT}">${escapeHtml(k)}</td><td style="padding:10px 0;border-top:1px solid ${C.border};color:${C.text};font:600 13px ${FONT};text-align:right">${escapeHtml(v)}</td></tr>`,
    )
    .join("");
  const steps = (b.steps ?? [])
    .map(
      (s, i) =>
        `<tr><td style="width:28px;vertical-align:top;padding:6px 0;color:${accent};font:700 13px ${MONO}">0${i + 1}</td><td style="padding:6px 0;color:${C.titanium};font:14px/1.55 ${FONT}">${escapeHtml(s)}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><meta name="supported-color-schemes" content="dark light"><title>${escapeHtml(b.subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg}">${escapeHtml(b.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:36px;height:36px;background:${C.crimson};border-radius:10px;text-align:center;vertical-align:middle;color:#FFFFFF;font:800 18px ${FONT}">V</td>
<td style="padding-left:12px"><div style="color:${C.text};font:800 16px ${FONT};letter-spacing:0.5px">VICTOR-X</div><div style="color:${C.muted};font:600 10px ${FONT};letter-spacing:1.6px;text-transform:uppercase">XAUUSD intelligence</div></td>
</tr></table></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:18px;padding:32px 28px">
<div style="height:3px;width:48px;background:${accent};border-radius:3px;margin-bottom:20px"></div>
<div style="color:${accent};font:700 11px ${FONT};letter-spacing:1.6px;text-transform:uppercase">${escapeHtml(b.eyebrow)}</div>
<h1 style="margin:10px 0 12px;color:${C.text};font:700 24px/1.3 ${FONT}">${escapeHtml(b.title)}</h1>
<p style="margin:0;color:${C.titanium};font:15px/1.6 ${FONT}">${escapeHtml(b.intro)}</p>
${b.code ? codeBlock(b.code) : ""}
${b.highlight ? `<div style="margin:24px 0;padding:18px;border:1px solid ${C.border};border-radius:14px;background:${C.bg};text-align:center"><div style="color:${C.muted};font:600 10px ${FONT};letter-spacing:1.6px;text-transform:uppercase">${escapeHtml(b.highlightLabel ?? "")}</div><div style="margin-top:8px;color:${C.text};font:700 22px ${MONO};letter-spacing:1px;word-break:break-all">${escapeHtml(b.highlight)}</div></div>` : ""}
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px">${rows}</table>` : ""}
${steps ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px">${steps}</table>` : ""}
${b.note ? `<p style="margin:24px 0 0;padding:14px 16px;border-left:3px solid ${accent};background:${C.bg};border-radius:8px;color:${C.titanium};font:13px/1.55 ${FONT}">${escapeHtml(b.note)}</p>` : ""}
</td></tr>
<tr><td style="padding:20px 8px;color:${C.muted};font:11px/1.6 ${FONT}">
Sent by VICTOR-X from its connected Gmail sender. VICTOR-X will never ask for your password, codes or Account ID by email, chat or phone. If you did not request this, you can ignore it or reset your password from the sign-in page.<br><br>
VICTOR-X is a research platform: balances are simulated, no orders are executed and nothing here is financial advice.
</td></tr>
</table></td></tr></table></body></html>`;
}

function renderText(b: Body): string {
  const lines = [`VICTOR-X — ${b.eyebrow}`, "", b.title, "", b.intro];
  if (b.code) lines.push("", `Code: ${b.code}`);
  if (b.highlight) lines.push("", `${b.highlightLabel ?? ""}: ${b.highlight}`);
  for (const [k, v] of b.rows ?? []) lines.push(`${k}: ${v}`);
  (b.steps ?? []).forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  if (b.note) lines.push("", b.note);
  lines.push(
    "",
    "—",
    "Sent by VICTOR-X from its connected Gmail sender. VICTOR-X never asks for your password, codes or Account ID.",
    "Research platform: balances are simulated, no orders are executed, not financial advice.",
  );
  return lines.join("\n");
}

function need(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Email template parameter "${name}" is required.`);
  return value;
}

function body(key: EmailTemplateKey, p: EmailParams): Body {
  const when = p.occurredAtIst ? [["Time (IST)", p.occurredAtIst] as [string, string]] : [];
  const rows = [...(p.detailRows ?? []), ...when];
  switch (key) {
    case "otp_verification":
    case "password_reset_otp": {
      const code = need(p.code, "code");
      if (!/^\d{4,6}$/.test(code)) throw new Error("Verification codes must be 4–6 digits.");
      const reset = key === "password_reset_otp";
      const minutes = p.expiresMinutes ?? 5;
      return {
        subject: reset ? "VICTOR-X password reset code" : "Your VICTOR-X verification code",
        preheader: `Your code expires in ${minutes} minutes.`,
        eyebrow: reset ? "Password reset" : "Email verification",
        title: reset ? "Reset your password" : "Verify your email",
        intro: reset
          ? "Enter this code on the VICTOR-X reset screen to choose a new password."
          : "Enter this code in VICTOR-X to confirm you own this email address.",
        code,
        note: `This code expires in ${minutes} minutes and can only be used once. Never share it — VICTOR-X staff will never ask for it.`,
      };
    }
    case "welcome":
      return {
        subject: "Welcome to VICTOR-X — your Account ID",
        preheader: "Your VICTOR-X Account ID is inside.",
        eyebrow: "Account created",
        title: "Welcome to VICTOR-X",
        intro: `Your account for ${need(p.email, "email")} is ready. Sign in with your Account ID and the password you created.`,
        highlightLabel: "Your VICTOR-X Account ID",
        highlight: need(p.accountId, "accountId"),
        steps: ["Open the VICTOR-X sign-in page.", "Enter your Account ID.", "Enter your password and sign in."],
        note: "Keep your Account ID somewhere safe. Your password is never included in emails. Use Get Account ID on the sign-in page if you lose it.",
        tone: "green",
      };
    case "account_id_recovery":
      return {
        subject: "Your VICTOR-X Account ID was recovered",
        preheader: "Your Account ID was viewed after code verification.",
        eyebrow: "Account ID recovery",
        title: "Account ID recovered",
        intro: `Your Account ID was displayed after ${need(p.email, "email")} was verified with a one-time code.`,
        highlightLabel: "Your VICTOR-X Account ID",
        highlight: need(p.accountId, "accountId"),
        rows,
        note: "If this wasn't you, reset your password from the sign-in page right away.",
      };
    case "password_changed":
      return {
        subject: "Your VICTOR-X password was changed",
        preheader: "Your password was changed and other sessions were signed out.",
        eyebrow: "Security",
        title: "Password changed",
        intro: "Your VICTOR-X password was changed. Other signed-in sessions were signed out.",
        rows: [...(p.accountId ? [["Account ID", p.accountId] as [string, string]] : []), ...rows],
        note: "If you didn't make this change, reset your password immediately using Forgot Password on the sign-in page.",
      };
    case "wallet_update":
      return {
        subject: "VICTOR-X wallet configuration updated",
        preheader: "Your simulated wallet configuration changed.",
        eyebrow: "Simulated wallet",
        title: "Wallet configuration updated",
        intro: "Your simulated account and wallet configuration was saved.",
        rows,
        note: "Balances are simulated for research. No real money is held or moved.",
        tone: "gold",
      };
    case "settings_update":
      return {
        subject: "VICTOR-X account settings updated",
        preheader: "Your account settings changed.",
        eyebrow: "Account settings",
        title: "Settings updated",
        intro: p.message ?? "Your VICTOR-X account settings were changed.",
        rows,
      };
    case "wallet_activity":
      return {
        subject: "VICTOR-X simulated wallet activity",
        preheader: "Your simulated balance changed.",
        eyebrow: "Simulated wallet",
        title: "Simulated balance updated",
        intro: "A manually recorded outcome changed your simulated balance.",
        rows,
        note: "Simulated research balance only — not real funds.",
        tone: "gold",
      };
    case "signal_outcome":
      return {
        subject: "VICTOR-X signal outcome recorded",
        preheader: "Your recorded outcome was saved.",
        eyebrow: "Signal outcome",
        title: p.headline ?? "Outcome recorded",
        intro: "Your manually recorded signal outcome was saved to your history.",
        rows,
        note: "Outcomes are self-reported research records. VICTOR-X does not execute orders.",
      };
    case "export_requested":
      return {
        subject: "VICTOR-X history export requested",
        preheader: "Your signal history export is being prepared.",
        eyebrow: "History export",
        title: "Export requested",
        intro: "We started preparing your signal history export. It downloads in your browser when ready.",
        rows,
      };
    case "export_completed":
      return {
        subject: "VICTOR-X history export completed",
        preheader: "Your signal history export finished.",
        eyebrow: "History export",
        title: "Export completed",
        intro: "Your signal history export finished and was downloaded in the browser that requested it.",
        rows,
        tone: "green",
      };
    case "export_failed":
      return {
        subject: "VICTOR-X history export failed",
        preheader: "Your signal history export could not be completed.",
        eyebrow: "History export",
        title: "Export failed",
        intro: p.message ?? "Your signal history export could not be completed. Please try again.",
        rows,
      };
    case "security_alert":
      return {
        subject: p.headline ? `VICTOR-X security alert: ${p.headline}` : "VICTOR-X security alert",
        preheader: "Important security activity on your VICTOR-X account.",
        eyebrow: "Security alert",
        title: p.headline ?? "Security activity",
        intro: need(p.message, "message"),
        rows,
        note: "If this wasn't you, reset your password from the sign-in page. Never share codes or passwords.",
      };
  }
}

export function renderEmail(key: EmailTemplateKey, params: EmailParams): RenderedEmail {
  const b = body(key, params);
  return { key, version: EMAIL_TEMPLATE_VERSIONS[key], subject: b.subject, html: renderHtml(b), text: renderText(b) };
}

/** Sample params for admin previews — clearly fake, never real account data. */
export function previewParams(key: EmailTemplateKey): EmailParams {
  const base: EmailParams = {
    email: "preview.user@gmail.com",
    accountId: "VX-PREVIEW000000",
    occurredAtIst: "24 Nov 2026, 19:30 IST",
    expiresMinutes: 5,
    detailRows: [["Example field", "Preview value"]],
  };
  if (key === "otp_verification" || key === "password_reset_otp") return { ...base, code: "000000" };
  if (key === "security_alert") return { ...base, headline: "Preview alert", message: "This is a template preview." };
  return base;
}
