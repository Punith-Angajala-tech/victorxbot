/** The email administrator is the VICTOR-X account whose email is the connected Gmail sender address. */
export function isSenderAccount(accountEmail: string | null, senderAddress: string | null): boolean {
  if (!accountEmail || !senderAddress) return false;
  return accountEmail.trim().toLowerCase() === senderAddress.trim().toLowerCase();
}
