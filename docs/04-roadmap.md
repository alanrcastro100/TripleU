# TripleU — Development Roadmap

> **Status:** Canonical v1.0 Roadmap (runtime-first).
> **Rule:** Every milestone requires frozen module LLDs, passing headless Vitest suites, and green `pnpm lint && pnpm typecheck && pnpm test` before tagging.

---

## v0.1 — Runtime Core (Headless)
**Goal:** A complete, zero-dependency headless simulation kernel in `@tripleu/runtime`.
- **Scope:** Monorepo scaffolding (`pnpm`, strict `tsconfig`, ESLint determinism rules, Vitest), `TickRateManager`, `EventBus` & `TimerManager`, `Node` / `Scene` / `Entity` / `EntitySprite` / `EntityTilingSprite` / `EntityText` / `Camera` (local→world 2D affine transforms with anchor/pivot/skew, `world`/`screen` space), `Script` composition & `ScriptHost`, `InputManager` (keyboard + mouse + multi-touch pointers + `InputFrame` recording), `RenderSnapshot` producer, `.u3proj` & flat `.u3scene.json` validator/loader, `StorageAdapter` / `PlatformAdapter` interfaces.
- **Exit Criteria:**
  - A scripted entity moves at fixed `dt` and responds to `InputFrame`s in Node with zero DOM/Pixi dependencies.
  - Replay test proves byte-identical `RenderSnapshot` streams across two runs with the same `(seed, InputFrame[])`.
  - FPS-independence test proves identical `RenderSnapshot` sequences when driven at simulated 30, 60, and 144 render FPS.
  - `@tripleu/runtime` bundle ≤ 50 KB min+gzip with 0 external dependencies.

## v0.2 — Renderer, Audio, Simple Collisions & Starter Game
**Goal:** Playable browser runtime with visuals, sound, grid systems, and basic collision detection.
- **Scope:** `@tripleu/renderer-pixi` (`AssetRenderManager` with `prev`→`curr` interpolation for sprites, `TilingSprite`, `Text` & `BitmapText`, camera, screen-space UI layer, viewport scaling/DPR), `AudioManager` + `SoundBasic` + `@tripleu/audio-webaudio` (with mobile gesture-unlock) + `RecordingAudioBackend`, `SimplePhysicsAdapter` (AABB/circle, solid/trigger, layer/mask, queries), `CoreSysGrid` / `CoreSysGridSeq`, `examples/starter-game`.
- **Exit Criteria:**
  - `examples/starter-game` runs smoothly in desktop and mobile browsers (touch + keyboard input, Web Audio unlocked on first gesture).
  - Headless tests verify `SimplePhysicsAdapter` overlap/raycast events and `AudioManager` bus overflow (`reject` / `stealOldest`).

## v0.3 — Editor Foundation & Play-in-Editor
**Goal:** Usable desktop editor capable of creating projects, importing assets, editing scenes, and playing games.
- **Scope:** Tauri v2 + React + Ant Design shell (Lato/Raleway typography, Light & Night AA themes, `editor-translations/` localization), Welcome screen, Project Details, File Manager (UUID manifest, rename/move, reference-checked delete, `assets.gen.ts` generator), Save & timestamped Autosave, Scene Editor (hierarchy, Pixi viewport, transform gizmos, Inspector), external Scripts tab (`esbuild` watcher + Diagnostics panel), Play-in-Editor (in-memory serialization + Restart banner on script change).
- **Exit Criteria:**
  - User can create a project, import a sprite, place it in a scene, attach an external `.ts` script, and run Play-in-Editor without manually editing JSON.
  - Renaming an asset in File Manager preserves all scene references and updates `assets.gen.ts`.

## v0.4 — Composable Scenes (Scene Nesting)
**Goal:** Scenes function both as levels and reusable multi-element objects / UI widgets.
- **Scope:** `SceneInstance` loader with relative-path `overrides`, deterministic prefixed IDs, and `CyclicSceneInstanceError` detection; `ctx.scenes.instantiate()`; Editor drag-scene-into-scene UX, override indicators, and one-click override revert.
- **Exit Criteria:**
  - A reusable screen-space animated UI character portrait `.u3scene.json` can be instanced in multiple scenes with per-instance overrides and spawned dynamically via script.
  - Circular scene references fail loudly in both Editor and headless runtime tests.

## v0.5 — Animation System
**Goal:** Deterministic, runtime-driven spritesheet and transform animations with visual authoring.
- **Scope:** Runtime `AnimationSystem` (Phase 6 of tick loop) supporting spritesheet clips (`loop` / `reset` / `stopAtLast` / `reverse`, `anim:frame` / `anim:finished` events), nine-slice rendering, and transform tweens (position, rotation, scale, skew, pivot, anchor, alpha, tiling offset, easings, duration, loop); Object Editor sprite/animation UI with live preview.
- **Exit Criteria:**
  - Headless tests verify exact frame transitions and `anim:finished` tick timing independent of render FPS.
  - Nine-slice UI panels and animated sprites author and preview cleanly in Object Editor.

## v0.6 — Complex Audio & Web Export Pipeline
**Goal:** Dynamic multi-clip audio and one-click static web game publishing.
- **Scope:** `SoundComplex` declarative state machine + `ctx.audio.transition()` + Object Editor audio state UI; Export Pipeline generating standalone `dist/web/` bundles (tree-shaken, zero unused adapters, mobile-browser playable).
- **Exit Criteria:**
  - `SoundComplex` intro→loop→combat→outro transitions pass headless `RecordingAudioBackend` tests and play smoothly in browser.
  - Exported `examples/starter-game` web bundle is ≤ 250 KB min+gzip (excluding user assets) and runs standalone from any static HTTP server.

## v0.7 — Optional Rapier Physics
**Goal:** Full 2D rigid-body physics via opt-in `@tripleu/physics-rapier`.
- **Scope:** `RapierPhysicsAdapter` implementing `PhysicsAdapter`, conditional WASM loading in Play-in-Editor, and conditional exclusion from exports when `physics.adapter !== "rapier"`.
- **Exit Criteria:**
  - Switching a project from `"simple"` to `"rapier"` works with identical script event subscriptions (`physics:enter` / `stay` / `exit`).
  - Export bundle with `"simple"` or `"none"` contains zero Rapier JS/WASM bytes.

## v0.8 — Desktop & Steam-Ready Export + Hardening
**Goal:** Native desktop packaging and full NFR verification.
- **Scope:** Tauri v2 game runner export targets (Windows `.msi`/NSIS installer, Linux `.AppImage`/`.deb`, macOS `.dmg`, and unpacked portable Steam-ready folder + CI template for cross-OS builds), NFR benchmark suite (≥ 1,000 sprites desktop / ≥ 300 mobile @ 60fps), full WCAG AA contrast & localization audit.
- **Exit Criteria:**
  - All NFR targets in [`00-architecture-overview.md`](00-architecture-overview.md#6-non-functional-requirements-nfrs) pass automated verification.
  - `examples/starter-game` exports and runs as both a Windows installer and a portable Steam-ready directory.

## v0.9 — Release Candidate → v1.0
**Goal:** Freeze contracts (`formatVersion: 1`), complete documentation, bugfix-only stabilization.
- **Exit Criteria:** Zero open P0/P1 bugs, frozen schemas, full API & user docs, green regression suite across all packages.

---

## Post-v1.0 (v1.1+)
- **Advanced Visual Rendering:** Filters (blur, glow, custom shaders), Masks, Blend Modes, and Video Textures.
- **Android / iOS Mobile Packaging:** Export target wrapping `dist/web/` via Tauri v2 Mobile (APK/AAB).
- **Steamworks SDK Plugin:** Optional Tauri Rust plugin (`steamworks-rs`) backing `StorageAdapter` (Steam Cloud) and platform APIs (achievements, overlay).
- **Optional Script Hot-Reload:** Opt-in dev convenience if demand warrants it.
