# ADR-006: Swappable Physics Adapter & Configurable Export Targets

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Games that only need AABB/circle hit detection should not pay Rapier's 1–2 MB WASM cost. Additionally, creators need to ship web builds, native desktop installers, and Steam-ready folders without rewriting game code.

## Decision
1. Define a unified `PhysicsAdapter` interface in `@tripleu/runtime` with three implementations: `NullPhysicsAdapter`, built-in zero-dep `SimplePhysicsAdapter` (v0.2), and optional `@tripleu/physics-rapier` (v0.7). When Rapier is disabled in `.u3proj`, its package and `.wasm` are omitted from exports and never initialized.
2. Build the Export Pipeline around a universal static Web Bundle (`dist/web/`), with pluggable target wrappers:
   - **v0.6:** Static Web (desktop + mobile browsers with multi-touch input & responsive viewport).
   - **v0.8/v0.9 (v1.0):** Tauri v2 Desktop Installers (Windows/Linux/macOS on host OS or CI matrix) and unpacked portable Steam-ready folders.
   - **Post-v1.0 (v1.1):** Android APK/AAB via Tauri v2 Mobile and optional `steamworks-rs` Tauri plugin.

## Consequences
- Minimal web exports stay ≤ 250 KB min+gzip.
- Scripts stay platform-agnostic through `PhysicsApi`, `StorageAdapter`, and `PlatformAdapter`.
- **Constraint:** Native desktop builds require the matching host OS toolchain or CI matrix.
