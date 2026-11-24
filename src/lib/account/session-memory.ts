/**
 * "Remember me" policy. When unchecked, the session ends with the browser session:
 * a cookie without expiry marks the live browser session; if it is gone on the next
 * start while the ephemeral flag is set, the stored session is signed out.
 */
const FLAG = "vx-ephemeral-session";
const COOKIE = "vx_session_alive";

export function rememberSessionChoice(remember: boolean): void {
  if (typeof window === "undefined") return;
  if (remember) {
    window.localStorage.removeItem(FLAG);
    return;
  }
  window.localStorage.setItem(FLAG, "1");
  document.cookie = `${COOKIE}=1; path=/; SameSite=Strict${window.location.protocol === "https:" ? "; Secure" : ""}`;
}

/** True when a non-remembered session survived a browser restart and must be ended. */
export function shouldEndEphemeralSession(): boolean {
  if (typeof window === "undefined") return false;
  if (window.localStorage.getItem(FLAG) !== "1") return false;
  return !document.cookie.split(";").some((part) => part.trim().startsWith(`${COOKIE}=`));
}

export function clearSessionChoice(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(FLAG);
}
