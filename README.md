# TripleU — Fixed-Step 2D Web Game Engine & Desktop Editor

[![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)](#)
[![Contract](https://img.shields.io/badge/formatVersion-1%20(frozen)-green.svg)](docs/01-contracts.md)

TripleU is a deterministic, fixed-timestep 2D web game engine (`@tripleu/*`) paired with a Tauri v2 + React + Ant Design desktop editor (`apps/editor`).

## Key Features

- **Zero-Dependency Headless Runtime (`@tripleu/runtime`):** Pure TypeScript simulation kernel with fixed `dt = 1 / tickRate`, seeded `mulberry32` PRNG (`ctx.rng`), monotonic IDs (`dyn_*`), and an 8-phase deterministic tick loop. Replay tests guarantee byte-identical `RenderSnapshot` streams across runs and frame rates.
- **PixiJS v8 Renderer (`@tripleu/renderer-pixi`):** Consumes immutable `RenderSnapshot`s with `prev` → `curr` frame interpolation, spritesheets, nine-slice panels, tiling sprites, standard & bitmap text, screen-space UI layers, and letterbox/stretch/integer viewport scaling.
- **Declarative Audio (`@tripleu/audio-webaudio`):** Bus-based audio routing (`master`, `music`, `sfx`, `ui`) with overflow policies (`reject` / `stealOldest`), mobile gesture-unlock, `SoundBasic`, and `SoundComplex` declarative audio state machines (`crossfade`, `onBar`, `onClipEnd`, `immediate`).
- **Composable Scenes (`SceneInstance`):** Every `.u3scene.json` works both as a standalone level and as a reusable nested prefab/UI widget with relative-path overrides, one-click revert, and cycle detection.
- **Deterministic Animation System:** Spritesheet clips (`loop`, `reset`, `stopAtLast`, `reverse`), nine-slice UI panels, and transform tweens (`linear`, `easeIn`, `easeOut`, `easeInOut`, `quartIn`, `quartOut`, `bounce`) ticked in Phase 6.
- **Pluggable 2D Physics:** Built-in `SimplePhysicsAdapter` (AABB/circle, solid/trigger, layer/mask, raycasts) plus optional opt-in `@tripleu/physics-rapier` WASM rigid-body physics (tree-shaken out of exports when unused).
- **Desktop Editor (`apps/editor`):** Visual Scene Editor (pan/zoom, rotated bounding boxes, Shift/Ctrl stepped transforms, grid overlays, drag-to-delete, custom right-click menus), Object Editor (live spritesheet canvas preview, clip range syntax `0-3`, nine-slice, tweens, SoundComplex states), UUID-based File Manager, Play-in-Editor, customizable keyboard shortcuts, Light & Night WCAG AA themes, English & Spanish localization, and custom icon/logo overrides.
- **One-Click Exports:** Static Web bundles (`dist/web/`), Tauri v2 desktop installers (Windows `.msi`/NSIS, Linux `.AppImage`/`.deb`, macOS `.dmg`), and Steam-ready portable folders.

## Workspace Packages

| Package | Path | Description |
| :--- | :--- | :--- |
| `@tripleu/runtime` | `packages/runtime` | Zero-dependency deterministic 2D simulation kernel |
| `@tripleu/renderer-pixi` | `packages/renderer-pixi` | PixiJS v8 interpolated snapshot renderer |
| `@tripleu/audio-webaudio` | `packages/audio-webaudio` | Web Audio API backend with bus mixing & gesture unlock |
| `@tripleu/physics-rapier` | `packages/physics-rapier` | Optional Rapier 2D WASM rigid-body physics adapter |
| `@tripleu/editor` | `apps/editor` | Tauri v2 + React + Ant Design desktop editor |
| `@tripleu/starter-game` | `examples/starter-game` | Playable example game built on `@tripleu/*` |

## Download & Run Standalone Editor (No CLI Required)

Download the pre-built desktop installer for your OS from the [**GitHub Releases**](https://github.com/alanrcastro100/TripleU/releases) page:

- **Windows:** `TripleU Editor_1.0.0_x64-setup.exe` (NSIS) or `TripleU Editor_1.0.0_x64_en-US.msi`
- **macOS:** `TripleU Editor_1.0.0_aarch64.dmg` (Apple Silicon) or `TripleU Editor_1.0.0_x64.dmg` (Intel)
- **Linux:** `TripleU Editor_1.0.0_amd64.AppImage` or `TripleU Editor_1.0.0_amd64.deb`

Install and launch **TripleU Editor** like any native desktop application — no Node.js, pnpm, or terminal required.

## Building from Source / Contributor Quickstart

Requires **Node.js ≥ 20** and **pnpm ≥ 9** (plus the [Rust toolchain](https://rustup.rs/) to compile native desktop installers).

```bash
# 1. Install dependencies
pnpm install

# 2. Build all workspace packages
pnpm build

# 3. Build a standalone bootable desktop installer + executable locally
#    Outputs to apps/editor/src-tauri/target/release/bundle/
pnpm build:editor

# 4. (Optional) Launch the Editor in hot-reload dev mode
pnpm --filter @tripleu/editor dev

# 5. (Optional) Run the Starter Game
pnpm --filter @tripleu/starter-game dev

# 6. Run full verification suite (lint, typecheck, headless + audit tests)
pnpm lint
pnpm typecheck
pnpm test
```

## Documentation

- **User Guides**
  - [Getting Started](docs/getting-started.md) — Install, create a project, script, play, and export
  - [Editor Guide](docs/editor-guide.md) — Scene Editor, Object Editor, shortcuts, custom icons & logo
  - [API Reference](docs/api-reference.md) — `@tripleu/runtime` (`ScriptContext`, nodes, animation, audio, physics) and backend adapters
- **Architecture & Specifications**
  - [Architecture Overview](docs/00-architecture-overview.md)
  - [Core Contracts & Schemas (`formatVersion: 1`, Frozen)](docs/01-contracts.md)
  - [Runtime Specification](docs/02-runtime-spec.md)
  - [Editor Specification](docs/03-editor-spec.md)
  - [Roadmap](docs/04-roadmap.md)
  - [Architecture Decision Records (`docs/adrs/`)](docs/adrs/)
  - [Module Low-Level Designs (`docs/lld/`)](docs/lld/)
- [Changelog](CHANGELOG.md)
