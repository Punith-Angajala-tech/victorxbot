const GMAIL_ADDRESS = /^[^\s@]+@gmail\.com$/i;

export function isGmailAddress(value: string): boolean {
  return GMAIL_ADDRESS.test(value.trim());
}