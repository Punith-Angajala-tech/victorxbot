# VICTOR-X roadmap

- [x] Stage 1 — Dashboard & visual design (simulated data, Dynamic Island, four-layer live calcs, health timer)
- [x] Stage 2 — Market data infrastructure (services, timeframes, quality monitor, Dukascopy loader, cTrader adapter)
- [ ] cTrader live feed — needs credentials + always-on relay server
- [ ] Dukascopy — verify fetch from published app (blocked from sandbox)
- [x] Live gold proxy — Binance PAXG/USDT stream + 1m history (default feed, simulator toggle)
- [x] Stage 3 — Economic intelligence engine: validated calendar + filters + countdown, news pipeline (validate/dedupe/classify), documented gold sentiment, macro engine (Treasury yields, ECB-fix dollar index, headlines), event risk monitor, provider health
- [ ] Calendar actual figures — Forex Factory free feed has none; needs a paid calendar source (e.g. Finnhub premium)
- [x] Stage 4 — Four-layer signal engine: data validation, regime, structure, liquidity/price action, indicators, momentum/ticks, confluence, session filter, levels, decision + validation, replay/walk-forward research modules
- [x] Stage 5 — Quantitative research lab (/research): features, statistics, 7 strategies, patterns, 4 baseline models, purged walk-forward, robustness/PBO, ensemble comparison, model registry, reports
- [x] Research storage — kept in this browser (user choice, no sign-in)
- [x] Prompt 06 core — independent indicator, raw-data, confluence, sample-adequacy and signal-quality checks (`/validation`; local reports; full performance verification and calibrated probabilities require separated outcome data)
- [ ] Prompt 07 — orchestration, lifecycle, scheduler, monitoring, deduplication, notifications, cloud history, and dashboard wiring implemented; end-to-end signal run awaits a healthy feed with sufficient completed bars
- [x] Stage 6 — Signal history is cloud-backed; research and validation remain browser-only by user choice
- [x] Stage 7 / Prompt 08 — Natasha assistant with original SVG avatar, bounded cursor expressions, validated VICTOR-X context, secure streaming AI, and one signed-in online conversation (send, save/reload, clear, and cooldown verified)
- [ ] Stage 8 — Remaining project-wide testing, performance and security hardening
- [x] Prompt 09 — Cinematic 3D entry with six scenes, adaptive quality, local launch settings, reduced-motion fallback and user-activated sound
- [x] Verify reported src/main.tsx and src/App.tsx diagnostics against this TanStack project and full typecheck; the named entry files are absent and the current preview build passes
