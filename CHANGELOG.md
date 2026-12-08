# Changelog

All notable changes to TripleU are documented in this file.

## [1.0.0] — 2026-12-07

### Highlights
- **Frozen Contracts (`formatVersion: 1`):** `.u3proj`, `.u3scene.json`, `ScriptContext`, and `RenderSnapshot` are frozen for v1.0.
- **Complete Documentation:** Added root `README.md`, `docs/getting-started.md`, `docs/editor-guide.md`, `docs/api-reference.md`, and expanded the in-app Documentation modal.
- **Workspace Release Versioning:** Aligned `@tripleu/runtime`, `@tripleu/renderer-pixi`, `@tripleu/audio-webaudio`, `@tripleu/physics-rapier`, `@tripleu/editor`, `tauri.conf.json`, `Cargo.toml`, and `@tripleu/starter-game` to `1.0.0`.
- **Pre-Release Editor Polish:**
  - Welcome screen logo watermark placeholder (overridable via `apps/editor/src/assets/logo.(svg|png)`) and New Project viewport width/height (default 1920×1080), scale mode, and pixel-art controls.
  - Asset Picker modal now allows editing Project Relative Path when importing new assets on node creation.
  - Double-clicking the selected node in the Scene Viewport cycles transform tools (`Select → Move → Rotate → Scale`).
  - Scale corner handles display directional resize cursors (`nwse-resize`, `nesw-resize`, `ew-resize`, `ns-resize`) matching node rotation.
  - Camera Inspector hides `Scale X`/`Scale Y` (Camera uses `Zoom` with scale fixed to `1`).
  - Fixed top-bar and context menu icon margins across `<EditorIcon>` usages.

## [0.9.0] — Release Candidate UI/UX Polish
- Real file-picker asset import with live texture previews in Scene Editor, Play Mode, and Object Editor.
- Customizable keyboard shortcuts (Save, Undo, Redo, Import Asset, Select/Move/Rotate/Scale) and tabbed Settings modal (`General`, `Editor`, `Shortcuts`) with built-in Documentation modal.
- Custom icon override system (`apps/editor/src/assets/icons/<name>.(svg|png)`) across Hierarchy, File Manager, top bar, and context menus.
- Dynamic rotated bounding boxes, radial per-axis scaling (`Shift` locks uniform scale, `Ctrl` snaps rotation to 5° and scale to 0.1), viewport pan/zoom, `CoreSysGrid` visual overlays, and Scene background color picker (opaque in-editor, true alpha in Play Mode).
- Hierarchy drag-to-delete red drop zone with configurable confirmation, folder-tree File Manager, UI rotation in degrees, and Object Editor clip editing with range syntax (`0-3`).
- Single active PixiJS WebGL renderer lifecycle between Edit Mode and Play Mode.

## [0.8.0] — Desktop & Steam-Ready Export + Hardening
- `DesktopExportPipeline` generating Tauri v2 desktop installers and unpacked Steam-ready portable bundles + cross-OS CI matrix template.
- NFR benchmark suite (deterministic replay + 500+ sprite budget), WCAG 2.1 AA contrast audit, and localization completeness audit.

## [0.7.0] — Optional Rapier Physics
- `@tripleu/physics-rapier` opt-in WASM rigid-body physics adapter implementing `PhysicsAdapter`, with conditional tree-shaking when unused.

## [0.6.0] — Complex Audio & Web Export Pipeline
- `SoundComplex` declarative audio state machine + `ctx.audio.transition()` + Object Editor Audio UI.
- `WebExportPipeline` generating standalone `dist/web/` bundles.

## [0.5.0] — Animation System
- Deterministic Phase 6 `AnimationSystem` (spritesheet clips, nine-slice rendering, transform tweens with `delaySec`, `quartIn`, `quartOut`, `bounce`).
- `ObjectEditorPanel` UI for spritesheets, clips, nine-slice, and tweens.

## [0.4.0] — Composable Scenes
- `SceneInstance` nesting with relative-path overrides, deterministic prefixed IDs, `CyclicSceneInstanceError` detection, `ctx.scenes.instantiate()`, and Editor override/revert UX.

## [0.3.0] — Editor Foundation & Play-in-Editor
- Tauri v2 + React + Ant Design desktop editor shell, Light/Night themes, i18n (`en`/`es`), File Manager + `assets.gen.ts`, Save/Autosave, Scene Editor, Scripts panel, and Play-in-Editor.

## [0.2.0] — Renderer, Audio, Simple Collisions & Starter Game
- `@tripleu/renderer-pixi`, `@tripleu/audio-webaudio`, `SimplePhysicsAdapter`, `CoreSysGrid`/`CoreSysGridSeq`, and `examples/starter-game`.

## [0.1.0] — Runtime Core (Headless)
- Zero-dependency `@tripleu/runtime` with `TickRateManager`, `EventBus`, `TimerManager`, 2D scene graph, `ScriptHost`, `InputManager`, `RenderSnapshot`, and `.u3proj`/`.u3scene.json` serialization.
