# ADR-002: Fixed-Step Determinism & Tick Order

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Unbounded determinism promises (cross-platform IEEE-754 float bit-identity, rollback netcode) are disproportionate for a v1.0 2D web engine, whereas underspecified tick ordering causes flaky tests and AI-invented bugs.

## Decision
1. Target **same-build fixed-step replay determinism**: identical `(build, seed, InputFrame[])` produces byte-identical `RenderSnapshot` streams regardless of render FPS.
2. Execute a strict 8-phase tick order (`Input Latch → Spawn Flush → Timers → onTick DFS → Physics → Animations → Destroy Flush → Snapshot Emission`) with `maxCatchUpTicks = 5`.
3. Events (`ctx.events.emit`) dispatch synchronously with a recursion guard (`32`); `destroy` is deferred to Phase 7.
4. Runtime dynamic node IDs use a deterministic monotonic counter (`"dyn_1"`, …); `ctx.rng` uses a per-node `mulberry32` stream seeded once from `hash32(projectSeed, node.id)`.
5. Enforce script purity statically (no-DOM `tsconfig` + ESLint `no-restricted-globals`) rather than a heavy VM/Web Worker sandbox.

## Consequences
- Enables deterministic bug replays and headless FPS-independence regression tests.
- Keeps stack traces, source maps, and debugging native across Node, Tauri, and browsers.
- **Out of scope (v1.0):** Cross-platform bit-identical floats, lockstep/rollback netcode, stateful live script hot-reload.
