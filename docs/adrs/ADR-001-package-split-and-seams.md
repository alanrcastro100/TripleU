# ADR-001: Package Split, Seams & Naming

- **Status:** Accepted
- **Date:** 2026-12-03

## Context
Coupling game simulation to PixiJS, Web Audio, Rapier WASM, or React/Tauri makes headless testing impossible, bloats exported games, and lets editor state leak into runtime logic.

## Decision
1. Split TripleU into `@tripleu/runtime` (zero dependencies, headless Node-testable), `@tripleu/renderer-pixi`, `@tripleu/audio-webaudio`, optional `@tripleu/physics-rapier`, and `apps/editor` (Tauri v2 + React + Ant Design).
2. Enforce four explicit contracts: `.u3proj`, `.u3scene.json`, `Script`/`ScriptContext`, and runtime seams (`RenderSnapshot`, `AudioBackend`, `PhysicsAdapter`, `StorageAdapter`, `PlatformAdapter`).
3. Use ES module imports exclusively in user scripts (no global `engine` namespace).
4. Standardize extensions as `.u3proj`, `.u3scene.json`, `.u3settings.json`, and generated `assets.gen.ts`.

## Consequences
- `@tripleu/runtime` runs in parallel isolated Vitest workers with zero DOM/WebGL mocks.
- Renderers, audio backends, physics engines, and platform layers are independently swappable.
- **Out of scope:** Supporting legacy `@wge/*` names or global script namespaces.
