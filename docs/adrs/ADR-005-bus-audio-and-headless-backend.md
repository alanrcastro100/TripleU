# ADR-005: Bus-Based Audio & Headless `AudioBackend`

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Hardcoding 6 fixed audio channels constrains games, and coupling `AudioManager` directly to Web Audio API breaks headless Node testing and mobile browser gesture-unlock flows.

## Decision
1. Model audio as a **bus graph** (master + configurable named buses, defaulting to 6 buses `ch0`…`ch5` where `ch0` has unlimited concurrency and `ch1`…`ch5` default to `10`). Lookup accepts either canonical bus `id` or editable `name`.
2. Split deterministic audio state (`AudioManager`, `SoundBasic`, `SoundComplex` declarative state machine + `ctx.audio.transition()`) in `@tripleu/runtime` from playback via `AudioBackend`.
3. Ship `@tripleu/audio-webaudio` (with automatic first-gesture `AudioContext.resume()` for mobile browsers) and built-in `NullAudioBackend` / `RecordingAudioBackend` for headless Vitest tests.

## Consequences
- Preserves the original 6-channel default while supporting arbitrary project bus layouts.
- Enables deterministic headless testing of `SoundComplex` transitions and bus overflow policies (`reject` / `stealOldest`).
