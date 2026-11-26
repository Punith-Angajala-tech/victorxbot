# VICTOR-X

VICTOR-X addresses multi-source market-data normalization, quantitative confluence scoring, and deterministic signal lifecycle management for XAUUSD research. It separates validated market inputs, pure analytical engines, account-owned persistence, and a React interface; the current live price source is explicitly labeled **PAXG/USDT**, a gold-backed-token proxy, not spot XAUUSD.

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=flat-square&logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
[![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)

**[Running application](https://victorxbot.lovable.app)** · [Test suites](src/lib/__tests__/) · [SQL migrations](drizzle/migrations/) · [Roadmap](roadmap.md)

## System architecture

Market prices and economic intelligence have separate validation paths. Research evaluates historical evidence independently: it does not feed model predictions back into signal decisions.

```mermaid
flowchart TD
    B[Binance PAXG: browser WebSocket and REST] --> M[Market normalization and health: src/lib/market/]
    D[Dukascopy: historical archive adapter] --> M
    F[Finnhub news / Forex Factory calendar / ECB rates / Treasury yields] --> C[Server fetch adapters and cache]
    C --> I[Economic validation and event risk: src/lib/intel/]
    M --> E[Deterministic signal engine: src/lib/engine/]
    M --> Q[Historical research: src/lib/quant/]
    E --> O[Scheduling, deduplication and lifecycle: src/lib/orchestration/]
    I --> O
    O --> S[Authenticated server functions and atomic procedures]
    S --> P[PostgreSQL with RLS: drizzle/migrations/]
    P --> U[React 19 / TanStack Start client]
    M --> U
    I --> U
    Q --> R[Worker execution and browser-local research store]
    R --> U
    E --> V[Independent audit: src/lib/validation/]
    V --> L[Browser-local append-only reports]
    L --> U
```

### Boundary decisions

- **Completed bars only:** forming and future bars are excluded from engine evaluation. Live PAXG timeframes use interval-specific exchange klines; simulator timeframes aggregate their own bars.
- **Data honesty:** prices, events and headlines carry provenance. Freshness is tracked separately; missing history or unavailable release figures are reported rather than substituted.
- **Pure analysis, explicit effects:** analytical calculations are independent of React. Provider I/O, server functions, storage adapters and workers form the effectful boundary.
- **Two persistence scopes:** signal/account history and the signed-in conversation are account-owned; research experiments, model registry and independent audit reports stay in the browser.
- **UTC internally:** timestamps remain UTC milliseconds/seconds; IST is a display conversion. The primary analysis window is 19:00–22:00 IST, with eligibility controlled through configuration rather than a hard-coded universal gate.

## Core engineering modules

File names in this table are relative to the directory shown unless a subdirectory is specified.

| Directory | Core files | Responsibilities | Structure / pattern |
|---|---|---|---|
| `src/lib/market/` | `services/MarketDataService.ts`, `services/TickProcessor.ts`, `services/CandleAggregator.ts`, `services/ConnectionManager.ts`, `services/FeedHealthMonitor.ts`, `providers/`, `lzma.ts` | Provider adapters, timestamp/price validation, tick ordering and deduplication, aggregation, connection recovery, health and historical archive decoding. | Adapter boundary; validated processing pipeline; connection state management. |
| `src/lib/engine/` | `SignalGenerationOrchestrator.ts`, `MarketStructureEngine.ts`, `LiquidityEngine.ts`, `TechnicalIndicatorEngine.ts`, `MomentumEngine.ts`, `ConfluenceEngine.ts`, `SignalValidationEngine.ts`, `config.ts` | Closed-bar analysis, four-layer evidence, fail-closed decisions, analytical levels and independent candidate validation. | Pure orchestration; centralized configuration; deterministic functions. |
| `src/lib/quant/` | `datasets.ts`, `features.ts`, `labels.ts`, `backtest.ts`, `stats.ts`, `robustness.ts`, `experiment.ts`, `registry.ts`, `integration.ts`, `store.ts` | Causal features, purged evaluation, strategies/models, statistical robustness, reproducible experiment records and registry checks. | Worker pipeline; `ResearchStore` adapter; isolated research evidence. |
| `src/lib/orchestration/` | `pipeline.ts`, `scheduler.ts`, `lifecycle.ts`, `deduplication.ts`, `monitoring.ts`, `notifications.ts`, `signals.functions.ts` | Dependency gating, scheduling, lifecycle transitions, duplicate suppression, invalidation, notifications and account-owned history. | Deterministic state rules; idempotency; authenticated persistence boundary. |
| `src/lib/intel/` | `EconomicCalendarService.ts`, `EconomicDataValidator.ts`, `NewsDeduplicationService.ts`, `NewsClassificationService.ts`, `GoldSentimentService.ts`, `MacroIntelligenceService.ts`, `EventRiskService.ts`, `EconomicDataCache.ts` | Calendar validation, news classification/deduplication, explained sentiment, macro factors, freshness and event risk. | Validation pipeline; aggregation; TTL cache with stale fallback and rate-limit backoff. |
| `src/lib/validation/` | `reference.ts`, `market-integrity.ts`, `score-audit.ts`, `statistics.ts`, `rules.ts`, `run.ts`, `store.ts` | Independent indicator calculations, candle integrity, score audits, sample adequacy, calibration and versioned reports. | Independent auditor; append-only report storage; explicit supersession. |
| `src/lib/wallet/` | `ledger.ts`, `outcomes.ts` | Pure balance/amendment calculations, signed manually recorded P&L and nullable TP/SL outcome answers. | Delta-based ledger model; transactional SQL persistence outside the pure module. |

Additional boundaries include `src/lib/email/` for OTP rules/templates and server-only delivery, `src/lib/events/` for sanitized UI activity, and `src/workers/research.worker.ts` for research execution. The cinematic entry and Observatory lazy-load their 3D scenes; Natasha receives bounded, validated context.

## Database schema and security

`drizzle/migrations/` contains ten ordered SQL migrations, `0000`–`0009`, with a journal under `meta/`. SQL is authoritative for policies, grants and procedures; `drizzle/schema.ts` supplies the ORM schema definition.

| Migration | Purpose |
|---|---|
| `0000_signal_orchestration.sql` | Signal records, lifecycle audit, pipeline executions, schedules, notifications, monitoring, scheduler state and idempotency records. |
| `0001_signal_monitor_updates_realtime.sql` | Signal monitoring update/realtime support. |
| `0002_secure_signal_lifecycle.sql` | Secure lifecycle procedures and revocation of earlier callable write functions. |
| `0003_notification_preferences.sql` | Notification preference storage. |
| `0004_natasha_single_conversation.sql` | Account-owned `natasha_conversations`. |
| `0005_natasha_send_cooldown.sql` | Conversation write restrictions and atomic request-slot claiming. |
| `0006_victorx_account_wallet_signal_outcomes.sql` | Profiles, configuration, simulated wallets, actions, outcomes, revisions and ledger procedures. |
| `0007_victorx_account_configuration_json_rpc.sql` | Validated JSON wrapper for account configuration. |
| `0008_preserve_unknown_signal_outcome_flags.sql` | JSON outcome wrapper preserving unanswered TP/SL flags as null. |
| `0009_gmail_email_automation_and_otp.sql` | Roles, OTP challenges, verification tokens, email outbox and preferences. |

### Relational model

- **Signals:** `signal_records` stores direction, data instrument, provenance, scores, entry/target/invalidation references, expiry and lifecycle state. `signal_lifecycle_events` and `signal_monitoring_snapshots` retain transition and monitoring evidence.
- **Execution history:** `pipeline_executions`, `analysis_schedule_runs`, `scheduler_state`, `signal_idempotency_records` and `signal_notifications` support scheduling, audit and duplicate suppression.
- **Accounts:** `profiles` stores generated Account IDs associated with auth identities; email remains with the auth identity. `account_configurations` and `account_wallets` reference the application profile. Both `funded` and `real` configuration labels represent simulated tracking, not custodial accounts.
- **Manual outcomes:** `user_signal_actions` records `TAKEN`/`SKIPPED`. `signal_outcomes` records `WIN`, `LOSS`, `BREAKEVEN` or `UNRESOLVED`; `signal_outcome_events` retains revision history. Unanswered TP/SL flags remain null.
- **Ledger:** `wallet_ledger` records opening balance, outcome and amendment entries, including previous/new balances, recorded P&L and idempotency keys. This is an append-only balance-delta audit trail, **not a double-entry accounting system**.
- **Conversation and email:** `natasha_conversations`, `user_roles`, `email_otp_challenges`, `email_verification_tokens`, `email_outbox` and `email_notification_preferences` implement owner-scoped conversation storage, protected roles and transactional email workflows.

### Enforcement boundaries

RLS and explicit grants govern application tables. Owner-readable records use `user_id = auth.uid()` or equivalent policies; account/wallet/outcome tables do not grant ordinary clients direct writes. OTP challenge and verification-token tables are service-only, with RLS enabled and no ordinary-user access policy.

`begin_pipeline_execution_secure`, `finish_pipeline_execution_secure`, `create_signal_record_secure`, `transition_signal_secure` and `record_signal_monitoring_update_secure` are service-role-only procedures. Authenticated server functions verify identity before invoking privileged persistence.

`save_account_configuration_json`, `record_user_signal_action` and `record_signal_outcome_json` expose controlled account operations. Their underlying procedures enforce ownership, input constraints, row locking and idempotency. Outcome amendments append revision evidence and apply the difference from prior P&L rather than crediting the full result again.

`claim_natasha_request_slot` enforces request spacing. `consume_email_verification_token` and `claim_email_outbox` are service-only atomic operations. Private provider credentials and email authorization stay server-side; browser-facing keys are publishable configuration, not administrative credentials.

## Quantitative and signal validation pipeline

The public analytical entry point is `generateSignal` in `src/lib/engine/SignalGenerationOrchestrator.ts`:

1. **Validate inputs:** `DataValidationService.ts` checks required history, bar integrity, reference prices and feed freshness. Critical failures prevent a directional signal.
2. **Classify regime:** `MarketRegimeService.ts` evaluates ADX, volatility and structure as a separate gating input.
3. **Compute four layers:**
   - **Structure:** `MarketStructureEngine.ts` evaluates swings, trend, break of structure (BOS) and change of character (CHoCH) across timeframes.
   - **Liquidity/price action:** `LiquidityEngine.ts` and `PriceActionEngine.ts` evaluate sweeps, rejection, breakout behavior and price-action evidence.
   - **Technical indicators:** `TechnicalIndicatorEngine.ts` evaluates moving averages, RSI, MACD, ATR, ADX, Bollinger bands and VWAP with explicit warm-up handling.
   - **Momentum/tick intelligence:** `MomentumEngine.ts` and `TickIntelligenceEngine.ts` evaluate momentum and available tick evidence without treating tick counts as exchange volume.
4. **Score and decide:** `ConfluenceEngine.ts` combines the layers; `SignalDecisionEngine.ts` applies evidence, agreement, conflict, regime and session/data gates.
5. **Calculate and validate levels:** `PriceLevelCalculationService.ts` builds analytical references. `SignalValidationEngine.ts` independently checks the candidate, trend consistency, level ordering and duplicate evidence. A directional result is issued only when validation succeeds; otherwise the result is `NO TRADE`.

Defaults in `config.ts` use layer weights **25/30/25/20**, directional evidence of at least **70**, at least **three agreeing and three valid layers**, and **zero critical data failures or opposing layers**. These are experimental configuration values, not calibrated probabilities or proven optimal thresholds.

The engine's compact snapshot/config fingerprints use **FNV-1a**, not a cryptographic replay archive. Reproducibility tests compare identical inputs and deliberately exclude future/forming bars; independent audit fingerprints likewise do not provide tamper-proof guarantees.

### Research and statistical checks

`features.ts` extracts causal features from validated datasets. `labels.ts` separates future outcome labels from features; research evaluation uses chronological/purged splits to limit leakage. `backtest.ts` models exits and transaction costs, drawdowns, performance metrics and seeded bootstrap confidence intervals.

`stats.ts` provides descriptive statistics, dependence/distribution tests and correlation analysis. `robustness.ts` implements deflated Sharpe calculations, probability of backtest overfitting, parameter perturbation and population stability checks. Historical engine replay and walk-forward evaluation live separately under `src/lib/engine/research/`.

`researchEvidence()` in `integration.ts` exposes only active, validated, checksum-verified registry evidence and returns `influencesDecision: false`. Neither research models nor independent validation reports alter four-layer decision thresholds.

## Testing and quality assurance

The domain test directory contains **28 Vitest suites**. The list below names all of them; an additional routing test lives at `src/test/app-routing.test.tsx`. No fixed passing-test count is claimed because it changes as coverage grows.

| Domain | Suites in `src/lib/__tests__/` | Verification focus |
|---|---|---|
| Engine and indicators | `engine-indicators.test.ts`, `engine-structure.test.ts`, `engine-signal.test.ts`, `indicators.test.ts`, `session.test.ts` | Hand-computed indicator values, warm-up bounds, BOS/CHoCH and sweep conditions, exact decision thresholds, stale/missing data and session boundaries. |
| Market and orchestration | `market-data.test.ts`, `market.test.ts`, `live-feeds.test.ts`, `health.test.ts`, `orchestration.test.ts` | Provider parsing, validation, aggregation, ordering/deduplication, freshness, scheduling, lifecycle and monitoring rules. |
| Research and audits | `engine-research.test.ts`, `quant-research.test.ts`, `validation.test.ts` | Stored historical fixtures, reproducible replay, no look-ahead, cost drag, chronological splits, independent calculations and statistical edge cases. |
| Economic intelligence | `economic-intel.test.ts` | Calendar/news validation, daylight-saving conversion, deduplication, risk tiers, macro calculations, cache fallback and rate-limit behavior. |
| Auth and ledger | `account-password.test.ts`, `wallet-ledger.test.ts`, `email-otp.test.ts`, `email-admin.test.ts`, `email-templates.test.ts` | Password/email rules, balance/amendment arithmetic, unknown outcomes, OTP purpose/expiry/cooldown constraints, admin identity and safe MIME/templates. |
| Client infrastructure | `app-events.test.ts`, `chunk-reload.test.ts`, `natasha-expression.test.ts`, `natasha-messages.test.ts`, `natasha-snapshot.test.ts`, `entry-preferences.test.ts`, `entry-quality.test.ts`, `entry-status.test.ts`, `observatory.test.ts` | Event sanitization/priorities, chunk recovery, transcript/context validation, expression rules, intro preferences/quality/status and Observatory state rules. |

Pure-domain tests are not proof of database concurrency behavior, complete browser workflows or live-provider availability. Remaining end-to-end verification is listed explicitly in the roadmap.

## Local setup and execution

### 1. Install

Use Bun, or a current Node.js release compatible with the package versions in `package.json`.

```bash
git clone <your-repository-url>
cd <repository-directory>
bun install
# npm alternative: npm install
```

### 2. Configure the environment

This repository currently has **no `.env.example`**; do not assume `cp .env.example .env` works. For a separately prepared export that includes a template, copy that template; otherwise provision the required configuration locally:

| Configuration | Scope | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Browser publishable configuration | Backend API endpoint; not a PostgreSQL connection string. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser publishable configuration | Client access subject to authentication and RLS. |
| `FINNHUB_API_KEY` | Server-only | Optional news-provider access. |
| `LOVABLE_DB_MIGRATION_URL` | Migration tooling only | Connection consumed by `drizzle.config.ts` when using a separately provisioned compatible database. |

Do not commit private credentials or place them in `VITE_*` variables. The current ignore file does not blanket-ignore `.env`, so keep local credentials out of version control explicitly. Authenticated features, OTP delivery and assistant requests require their server integrations; cloning source alone does not provision them or copy users/data.

### 3. Database migrations

For an authorized, separately provisioned backend compatible with the migrations, set the migration connection in the shell and run:

```bash
bunx drizzle-kit migrate
# npm alternative: npx drizzle-kit migrate
```

The SQL assumes backend-provided `auth.users`, `auth.uid()` and the `anon`, `authenticated` and `service_role` roles. An empty standalone PostgreSQL instance is therefore **not sufficient**. The hosted project's migration credentials are platform-managed and are not included in a clone; do not run this command against it without the authorized migration path. Prefer the committed migration sequence over `drizzle-kit push`, which is not a replacement for these procedural/security changes.

### 4. Run tests

```bash
bun run test
# npm alternative: npm run test

# Target a suite with Vitest:
bunx vitest run src/lib/__tests__/engine-signal.test.ts
```

The `test` script runs `vitest run`; `bun test` is Bun's separate test runner and is not the documented Vitest command.

### 5. Start development

```bash
bun run dev
# npm alternative: npm run dev
```

Open the local URL printed by Vite. The managed development environment uses port 8080; a separate checkout may select another port. `bun run build` creates the production build; hosting must support the server runtime and configured integrations, not only static HTML.

## Engineering roadmap

Pending work from [roadmap.md](roadmap.md):

- Configure cTrader Open API credentials and an always-on live relay; an adapter exists but the live source is not configured.
- Verify Dukascopy historical fetching from the published environment; sandbox fetching was blocked.
- Add an authorized calendar source for actual release figures; the free Forex Factory feed does not provide them.
- Complete healthy-feed end-to-end orchestration and `TAKEN`/`SKIPPED`/outcome workflows using genuine validated signals, not seeded examples.
- Exercise wallet-settings and outcome confirmation emails end to end.
- Extend project-wide testing, performance and security hardening.

## Scope and limitations

VICTOR-X is a research application, not financial advice or a broker execution system. Wallets and recorded outcomes are simulated; there are no real-money deposits, withdrawals or automated orders. PAXG/USDT is not spot gold, the ECB-weighted dollar measure is an approximation rather than a live DXY feed, and neither confluence scores nor backtest results establish future performance.
