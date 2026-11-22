# Prompt 09 — Cinematic VICTOR-X Entry

## Outcome
Add a cinematic, interactive entry that leads into the existing dashboard without replacing its data, analysis, validation, or Natasha features. The reported `src/App.tsx` does not exist in this TanStack Start project; implementation will use file routes.

## Work
1. Add a first-visit launch gate and a client-only `/entry` route. Add `/settings` because the current Settings item is only a placeholder. Provide “every launch,” “once per browser session,” “first visit,” and “never,” plus replay. Default to first visit; store these preferences in versioned browser storage because no settings store exists. Skip and Enter remain immediately available.
2. Build the five-scene cinematic with React Three Fiber and Three.js, using procedural geometry and the existing VX identity—no image assets. Animate the reveal, camera, energy rings, holographic layers, and pointer response; keep 3D isolated from market and signal logic.
3. Drive initialization labels from existing feed, timeframe, calendar/news, engine, and validation results. Show unavailable/degraded states honestly; do not invent prices, percentages, signal health, or Natasha readiness. Natasha remains unverified until a real response succeeds.
4. Add measured adaptive quality, reduced-motion and low-capability 2D fallback, touch-safe controls, and optional Web Audio that stays muted until enabled after a user gesture. Dispose scene resources and listeners when leaving.
5. Add pure tests for preferences and status mapping; verify skip, enter, replay, first-visit behavior, reduced-motion fallback, and desktop/current/mobile layouts in the browser.

## Technical choices
- Install Three.js, React Three Fiber 9, Drei 10, and Three.js types for this React 19 project. Keep the Canvas route `ssr: false` and dynamically load the scene.
- No database changes or extra AI warm-up calls. Data-status labels come from existing client hooks; only a successful Natasha response may be labeled ready.
- Record actual sandbox rendering observations, but do not claim real-device 60 FPS or audible sound quality; those require the user’s GPU and speakers.