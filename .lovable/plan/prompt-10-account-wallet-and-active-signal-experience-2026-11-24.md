# Prompt 10 — Account, Wallet, and Active Signal Experience

## User-facing work
- Keep the existing dashboard, research, validation, Natasha, and cinematic entry intact. Add account setup, Active Signals, Wallet, and Account Settings pages; preserve `/settings` for the existing launch preferences.
- Replace the current basic account form with Gmail OTP registration, password creation, Account ID/password access, verified Account ID retrieval, password recovery, and clear provider-configuration states. Preserve existing social sign-in where compatible. Never claim an email was sent when delivery is not configured.
- Add account configuration choices for funded or real profiles, clearly labeled as simulated settings. Show account ID, simulated balances, limits, and creation date.
- Present only real approved engine outputs in the signal overlay and active list. Use stored expiry timestamps; add Taken/Skipped actions, manual outcome recording, history filters/details, and auditable corrections.
- Update the wallet only for confirmed manually recorded outcomes. Skipped, unresolved, generated, expired, or merely Taken signals must not change its balance. Clearly state that nothing is executed and balances are simulated.

## Technical approach
- Use the existing Lovable Cloud Auth session and TanStack Start server functions. Keep account-ID/email mapping private, return generic login/retrieval errors, validate inputs server-side, and use Auth for OTPs, passwords, and sessions rather than storing credentials or OTPs in application tables.
- Generate unique, non-sequential account IDs on the server. Create optional profile fields only if the pending profile-data answer is Yes; keep required account identity/configuration separate.
- Extend the existing signal records and lifecycle source of truth; add owner-scoped action, outcome, account-configuration, wallet, and immutable ledger records only where needed. Use atomic database procedures and idempotency for outcome-to-ledger updates, with explicit grants, RLS, and owner checks.
- Keep analysis decisions and prices unchanged. Add pure tested modules for wallet math, outcome validation, status transitions, and expiry; add UI around existing signal levels and stored timestamps.
- Apply schema changes through the managed migration workflow, regenerate types, and test concrete balance/idempotency rules. Verify sign-up/sign-in/recovery and signal-to-ledger flows in the browser when the email sender and test session allow it; check mobile layouts and build output.

## Decisions and limits
- The profile-details question is open; profile-specific fields and schema depend on the answer. Account ID and wallet functionality still require separate account data either way.
- Cloud Auth OTP and password-reset emails can use its managed sender, subject to hosted auth settings. No project or workspace sender domain is configured for the custom welcome email, so keep that feature clearly configuration-required until a sender is set up. The six-digit code length must match the hosted Auth setting; its length and expiry are not controlled by app code.
- No bank deposits, withdrawals, broker connections, order execution, or real-money balances are included.
- The reported `src/main.tsx` is not present; this is a TanStack Start project, so the implementation targets the attached Prompt 10 instead.
