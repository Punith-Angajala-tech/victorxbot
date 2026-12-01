<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Architecture

- Analysis math lives in pure modules under `src/lib/analysis` and `src/lib/market` with tests in `src/lib/__tests__`; UI only renders their outputs — keeps every algorithm independently testable.
- Every price, event or headline carries a `Provenance` and renders a `ProvenanceBadge` — simulated data must never look live.
- Market data flows provider (`src/lib/market/providers`) → `MarketDataService` (TickProcessor, CandleAggregator, ConnectionManager, FeedHealthMonitor in `src/lib/market/services`) → UI; providers never bypass validation — one place enforces dedupe, ordering and price checks.
- Credentialed providers (cTrader, Finnhub) run server-side only; `config.functions.ts` reports env-var presence, never values — keys must not reach the browser.
- Public keyless feeds (Binance PAXG WebSocket/REST) run in the browser; external news/calendar/macro fetches go through `feeds.functions.ts` server functions via `cachedFetch` (TTL, stale fallback, 429 backoff, retry) with pure parsers alongside — avoids CORS, limits provider calls and keeps parsing testable.
- Economic intelligence (calendar, news pipeline, sentiment, macro, event risk, provider health) lives in pure modules under `src/lib/intel`; `useEconomicIntel` runs one query per provider and evaluates them for all panels — one fetch per source, every rule testable.
- The signal engine lives in pure modules under `src/lib/engine` (data validation → regime → four layers → confluence → decision → price levels → independent validation), tuned only through `EngineConfig` in `config.ts`; `generateSignal` is deterministic and returns NO TRADE unless every rule and check passes — every signal is reproducible from its snapshot hash.
- Engine analysis uses completed bars only; live PAXG timeframes come from per-interval Binance klines via `useTimeframeData`, the simulator aggregates its own 1m bars — no forming bars, no mixing of tick counts with exchange volume.
- Research replay/walk-forward (`src/lib/engine/research`) only ever sees bars before each evaluation point and tests run against a stored real PAXG fixture — no look-ahead, reproducible results.
- Every intelligence module exposes source, retrieval time and `Freshness` separately from `Provenance` — live data can still be stale.
- Proxy instruments carry their own `instrument` name through ProviderInfo → snapshot → UI and are never labeled XAUUSD — PAXG/USDT is not spot gold.
- Timestamps are stored as UTC ms/s and converted to IST only for display — avoids mixed-zone bugs.
- Missing data is reported (incomplete bars, missing counts), never filled or substituted.
- Time-dependent UI reads `useNow()`/`useMarketFeed()`, which are null until mount — avoids SSR hydration mismatches.
- Canvas libraries (Lightweight Charts) get colors via `resolveCssColor()` from CSS tokens and are imported dynamically inside effects — they can't parse oklch and touch the DOM.
- Quantitative research lives in pure modules under `src/lib/quant` (datasets → causal features → labels/purged splits → stats, strategies, patterns, ML, robustness, ensemble → experiment record), runs in `src/workers/research.worker.ts`, and persists through the `ResearchStore` adapter (`store.ts`) — swapping browser storage for a backend touches one file.
- Research models reach the dashboard only via `researchEvidence()` for an active, validated, checksum-verified registry entry and always carry `influencesDecision: false` — research must never change four-layer thresholds or decisions.
- Independent analytical audits live in pure modules under `src/lib/validation` and produce versioned append-only browser reports; they never alter signal decisions, and local fingerprints are not tamper-proof or full replay archives.
- Signal orchestration decisions stay in testable pure modules under `src/lib/orchestration`; authenticated server functions persist account-owned history, and database procedures enforce atomic lifecycle changes and idempotency — this separates deterministic analysis from identity-scoped storage.
- Account and wallet writes use authenticated server functions and database procedures; balances change only through atomic, idempotent ledger entries for manually recorded outcomes.
- Natasha expression and cursor rules stay in pure, tested modules under `src/lib/natasha`; UI renders those states and supplies only bounded, validated context to server-side assistant calls so animation and data honesty remain independently verifiable.
- Natasha's single conversation remains an account-scoped UIMessage transcript; a shared pure validator treats empty history as valid and rejects malformed saved messages, while authenticated server requests keep reads and writes owner-scoped.
- The cinematic entry uses a client-only R3F `/entry` route; pure `src/lib/entry` preferences and status rules keep launch policy separate from signal analysis.
- Mobile navigation uses a separate horizontally scrollable icon strip below the brand/access row, preventing page-width overflow while keeping destinations reachable.
- All app email goes through `src/lib/email` (pure templates/MIME/OTP rules + `*.server.ts` Gmail sender and `email_outbox` automation, loaded inside handlers); OTP codes are HMAC-peppered, purpose-bound and never stored in the outbox — one auditable, retryable path for every email.
- Registration, Account ID recovery and password reset use app-issued numeric OTPs (`otp-auth.functions.ts`) with public Cloud Auth sign-up disabled; accounts are created server-side only after a verified token — no magic links, no client-side sign-up.
- UI activity flows through the `AppEventBus` (`src/lib/events`) with sanitized text; the global Dynamic Island and Observatory only render published events — no simulated progress.
- Observatory stage, ticker and projection rules are pure modules in `src/lib/observatory`; the R3F scene is lazy-loaded with tiered quality and a flat fallback — states stay testable and 3D never blocks the page.
- Scalper Mode lives in pure modules under `src/lib/engine/scalper` with its own versioned `SCALPER_CONFIG` (deep-merged over `DEFAULT_CONFIG`, never mutating it); it reuses the four-layer engines, emits real per-stage callbacks, rescans only on a new completed 1M bar within bounds, and saves approved signals to `signal_records` with `payload.mode = "SCALPER"` — Standard Mode stays untouched and no NO TRADE card exists in Scalper UI.
