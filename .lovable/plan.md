# Plan: Independent validation layer

## User-facing work
- Add a dedicated VICTOR-X validation screen that runs checks against actual completed market bars and the current signal; show clear unavailable/insufficient-evidence states rather than fabricated results.
- Show numerical comparisons, data-integrity findings, sample uncertainty, signal-quality gates, validation history, and exportable reports.
- Keep saved validation reports in this browser by default, separate from Research lab experiments; do not create demo history or add sign-in.

## Technical approach
- Add pure, independently implemented reference calculations and verification services under `src/lib/validation`, with deterministic tests alongside existing library tests.
- Verify existing EMA, RSI, ATR, ADX, VWAP, MACD, and Bollinger outputs without calling their primary implementations from the reference layer; audit OHLC/timestamps, sample adequacy, calibration metrics, multiple-testing corrections, confluence, and signal gates.
- Integrate the validation flow with the existing engine and market data pipeline without changing signal-generation decisions or enabling trade execution.
- Store finalized reports through a small versioned browser-storage adapter; expose UTC/IST metadata, provenance, versions, checks, warnings, status, and reproducibility identifiers.
- Add a route with unique metadata and navigation entry, using the current semantic design tokens and existing controls.
- Record the new module boundary in `AGENTS.md`, update the roadmap, run targeted tests and typecheck, inspect preview diagnostics, and commit the finished changes.

## Scope boundary
- The reported `src/main.tsx` error is not present: this project uses TanStack Start and that file does not exist.
- No backend or database is connected. Online persistence and sign-in will remain out of scope unless selected; browser-local reports are the current working assumption.
- Calibration can only be reported as available when real probabilistic outputs and chronologically separate evaluation data exist; no confluence score will be treated as probability.
