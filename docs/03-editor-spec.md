# TripleU — Engine Editor Specification (`apps/editor`)

> **Status:** Canonical v1.0 Editor Specification.
> **Tech Stack:** Tauri v2 (desktop shell) + React + TypeScript + Ant Design (with theme overrides). Consumes `@tripleu/runtime`, `@tripleu/renderer-pixi`, `@tripleu/audio-webaudio`, and optionally `@tripleu/physics-rapier`.

---

## 1. Architecture & Runtime Isolation

- The Editor owns a mutable in-memory **`EditorDocument`** (draft `.u3proj` + open `.u3scene.json` files + undo/redo command stack).
- **Edit Mode Viewport:** A pure projection adapter translates `EditorDocument` state directly into a `RenderSnapshot` fed to `@tripleu/renderer-pixi`, layered with editor-only gizmos (selection box, transform handles, grid overlay). No runtime tick loop executes in Edit Mode.
- **Play-in-Editor:** Serializes the current in-memory `EditorDocument` (no forced save-to-disk), transpiles user `.ts` scripts via `esbuild`, and mounts a fresh isolated `@tripleu/runtime` + renderer + Web Audio instance. Stopping Play Mode disposes all runtime resources cleanly.
- **Zero shared mutable state:** The Editor never mutates live runtime `Node` objects.

---

## 2. Screens & User Stories

### 2.1 Welcome
- **US-W1:** Create a new project (chooses folder, project name, default viewport/tickRate; writes initial `.u3proj`, entry `.u3scene.json`, `assets.gen.ts`, and script `tsconfig.json`).
- **US-W2:** Open an existing `.u3proj` or pick from recent projects (stored in `.u3settings.json`).
- **US-W3:** Access documentation, keyboard shortcuts, and Settings directly from Welcome.

### 2.2 Project Details
- **US-P1:** Edit project name, `tickRate` (`15..240`), `maxCatchUpTicks`, viewport dimensions, `scaleMode` (`letterbox` / `stretch` / `integer`), and `pixelArt` flag.
- **US-P2:** Configure **module toggles** — specifically Physics Adapter (`none` / `simple` / `rapier`). Disabling Rapier skips WASM init in Play Mode and excludes it from exports.
- **US-P3:** View project `seed` (read-only after first save; explicit "Reset Seed" action shows a determinism warning).
- **US-P4:** Configure audio buses (add/remove/rename buses, set `volume`, `maxConcurrent`, `onOverflow`).

### 2.3 Scene Editor
- **US-S1:** View and edit the scene hierarchy tree (create, rename, reparent, enable/disable, reorder, delete nodes).
- **US-S2:** Drag assets from File Manager onto the viewport to create `EntitySprite` nodes; drag a `.u3scene.json` onto the viewport or hierarchy to create a `SceneInstance` (with cycle prevention).
- **US-S3:** Move, rotate, scale, skew, adjust anchor/pivot, and reorder selected entities visually with gizmos and optional grid snapping; edit local `transform`, `zIndex`, `visible`, `space` (`world` / `screen`), text/tiling properties, collider, and script `props` in the Inspector.
- **US-S4:** On a `SceneInstance`, inspect child nodes and author targeted `overrides` (visually marked as overridden, with one-click revert to source scene value).
- **US-S5:** Launch/Stop/Restart **Play-in-Editor** with live console log output and pause/single-tick step controls.

### 2.4 Object Editor
- **US-O1 (Sprites & Text):** Configure spritesheet slicing (cell width/height, margin/spacing), define named animation clips (row/frames, FPS, `loop` / `reset` / `stopAtLast` / `reverse`), preview animation playback, configure nine-slice insets, `EntityTilingSprite` tile offsets/scales, `EntityText` standard/bitmap font styles, and author transform tweens (position, rotation, scale, skew, pivot, anchor, alpha, easing, duration, loop).
- **US-O2 (Audio):** Configure `SoundBasic` (bus, volume, loop) and `SoundComplex` (named states mapped to audio UUIDs, auto-transitions on `clipEnded`, transition mode, `fadeMs`) with live preview.

### 2.5 File Manager
- **US-F1:** Import assets (textures, audio, fonts, bitmap fonts) from disk; assigns immutable UUIDv4 + unique logical `key`, writes `.u3proj`, and regenerates `assets.gen.ts`.
- **US-F2:** Rename or move files/folders freely; updates only `path` in `.u3proj` without touching any `.u3scene.json` or script.
- **US-F3:** Delete assets with a reference check listing every scene/node using that UUID; confirmed deletion leaves scenes intact and renders a `missing-texture` placeholder in the Editor.

### 2.6 Scripts (External Editor Workflow)
- **US-SC1:** Create a new `.ts` script from a template (registers UUID in `.u3proj` and regenerates `assets.gen.ts`).
- **US-SC2:** Open any registered script in the user's configured external IDE (default: OS default / VS Code).
- **US-SC3:** Watch project `.ts` files, run fast `esbuild` transpile + TypeScript diagnostics + determinism lint checks, and display errors with file/line links in a Diagnostics panel.
- **US-SC4:** When scripts change during Play-in-Editor, display a *"Scripts updated — Restart"* banner (plus optional auto-restart preference); no stateful mid-tick hot-reload in v1.0.

### 2.7 Settings
- **US-ST1:** Configure autosave interval (`30s..3600s`), backup retention count (`1..50`), theme (`light` / `night`), UI language, external editor command, and keymap. Saved to `.u3settings.json` (never bundled into exported games).

---

## 3. Design System Overrides

Built on Ant Design tokens with explicit project overrides:
- **Typography:** **Lato** (body & UI controls) and **Raleway** (headings).
- **Color Themes:**
  - **Light theme:** Uses a darker, grounded palette for strong visual hierarchy.
  - **Night theme:** First-class theme (not an inversion hack) using a brighter, high-legibility accent palette.
  - Both themes must pass **WCAG 2.1 AA** contrast verification across all text, inputs, badges, and diagnostics.

---

## 4. Localization

- Two separate translation roots:
  - `editor-translations/<locale>.json` — Editor UI chrome (app-scoped).
  - `translations/<locale>.json` — Optional user game text (project-scoped).
- Tag-based lookup (`t("sceneEditor.toolbar.play")`); English (`en`) is the canonical default.
- Fallback chain: `selectedLocale → en → rawKey` (logged as warning in dev).
- Zero hardcoded user-facing strings inside React components.

---

## 5. Save & Autosave

- Manual save writes formatted, deterministic JSON to `.u3proj` and modified `.u3scene.json` files (atomic temp-file + rename to prevent corruption).
- Autosave runs on the configured interval (`30s..3600s`, default `120s`) and writes plain timestamped `.u3proj` / `.u3scene.json` copies into a local `.tripleu-backups/` folder, pruning oldest copies beyond `retentionCount` (default `10`). Backups are plain diffable JSON.

---

## 6. Export Pipeline (Configurable Outputs)

Export always builds a **universal static Web Bundle** first, then optionally wraps it for configured platform targets:

| Target | Output | Availability |
|---|---|---|
| **Web (Static / itch.io / PWA)** | `dist/web/` (`index.html`, bundled JS, referenced assets, optional Rapier `.wasm` only when enabled) — playable on desktop & mobile browsers | **v0.6** |
| **Desktop Installer** | Windows (`.msi` / NSIS `.exe`), Linux (`.AppImage` / `.deb`), macOS (`.dmg`) via thin **Tauri v2 game runner** | **v0.8 / v0.9 (v1.0)** |
| **Steam-Ready Folder** | Unpacked portable Tauri desktop folder (no installer) ready for SteamPipe upload | **v0.8 / v0.9 (v1.0)** |
| **Android APK/AAB** | Tauri v2 Mobile packaging | **Post-v1.0 (v1.1)** |
| **Steamworks SDK Plugin** | Optional Tauri Rust plugin (`steamworks-rs`) for achievements, cloud saves, overlay | **Post-v1.0 (v1.1)** |

> **Host-OS Build Constraint:** Tauri compiles native desktop binaries for the host OS. The Editor builds locally for the current OS (when Rust/toolchain is installed) or exports a self-contained Tauri project + GitHub Actions matrix workflow for cross-OS builds.
