/** Builds a base64url RFC 2822 multipart/alternative message for the Gmail API. */
function b64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function encodeHeader(value: string): string {
  return /^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`;
}

function wrap76(value: string): string {
  return value.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

export interface MimeInput {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId?: string;
  boundary?: string;
}

export function buildMimeMessage(input: MimeInput): string {
  if (/[\r\n]/.test(input.to) || /[\r\n]/.test(input.subject) || /[\r\n]/.test(input.from.address)) {
    throw new Error("Email headers cannot contain line breaks.");
  }
  const boundary = input.boundary ?? `vx_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const lines = [
    `From: ${encodeHeader(input.from.name)} <${input.from.address}>`,
    `To: ${input.to}`,
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    ...(input.messageId ? [`X-VICTORX-Event: ${input.messageId}`] : []),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64(input.text)),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64(input.html)),
    `--${boundary}--`,
    "",
  ];
  return lines.join("\r\n");
}

export function toBase64Url(message: string): string {
  return b64(message).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
