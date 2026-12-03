# TripleU — Architecture Overview

> **Status:** Canonical v1.0 Architecture Specification (supersedes `Planning_Document_v02.md`).
> All architectural decisions are backed by ADRs in [`docs/adrs/`](adrs/).

---

## 1. Product Split & Package Boundaries

TripleU is split into independent packages and an editor application so game logic is 100% decoupled from rendering, audio hardware, physics engines, and editor UI.

| Package / App | Type | Runtime Dependencies | Headless Testable (Node)? | Responsibility |
|---|---|---|---|---|
| `@tripleu/runtime` | npm library | **None (zero deps)** | Yes | Fixed-step tick loop, scene graph, `ScriptHost`, `InputManager`, `AudioManager` (logic/buses), `RenderSnapshot` producer, `PhysicsAdapter` + `SimplePhysicsAdapter`, `StorageAdapter`/`PlatformAdapter`, serialization, `CoreSys*`. |
| `@tripleu/renderer-pixi` | npm library | `@tripleu/runtime`, `pixi.js` | No (needs WebGL/Canvas) | Stateless PixiJS v8 consumer of `RenderSnapshot`s with tick interpolation, camera & screen-space UI layering. |
| `@tripleu/audio-webaudio` | npm library | `@tripleu/runtime` | No (needs Web Audio) | Web Audio API implementation of `AudioBackend` with mobile gesture-unlock handling. |
| `@tripleu/physics-rapier` | npm library (optional) | `@tripleu/runtime`, `@dimforge/rapier2d-compat` | Yes (WASM in Node) | Optional Rapier2D implementation of `PhysicsAdapter`; omitted from build when disabled. |
| `apps/editor` | Tauri v2 desktop app | All packages above, React, Ant Design | No (needs WebView) | Visual project/scene/object/file editor, script diagnostics, Play-in-Editor, and Export Pipeline. Contains **zero** game logic. |

### The Four Core Contracts

The Editor and Runtime communicate exclusively through four versioned contracts defined in [`01-contracts.md`](01-contracts.md):

1. **Project Manifest** (`.u3proj`) — UUID asset registry, scene/script registry, settings, module toggles.
2. **Scene File** (`.u3scene.json`) — Composable node trees, script bindings, `SceneInstance` nesting/overrides.
3. **Script API** (`Script`, `ScriptContext`) — User game code lifecycle and sandboxed service surface.
4. **Snapshot & Backend Seams** (`RenderSnapshot`, `AudioBackend`, `PhysicsAdapter`, `PlatformAdapter`).

> **Rule of thumb:** If a feature cannot be tested headless in Node via Vitest without DOM, Pixi, or Web Audio, it belongs outside `@tripleu/runtime`.

---

## 2. Monorepo Layout

Managed with `pnpm` workspaces:

```text
TripleU/
├── AGENTS.md                       # AI agent entry point & guardrails
├── package.json                    # Workspace root scripts (build, test, lint, typecheck)
├── pnpm-workspace.yaml
├── tsconfig.base.json              # Strict shared TypeScript config
├── docs/
│   ├── 00-architecture-overview.md # This document
│   ├── 01-contracts.md             # Canonical schemas & Script API
│   ├── 02-runtime-spec.md          # Runtime functional requirements & invariants
│   ├── 03-editor-spec.md           # Editor screens, UX, localization, export
│   ├── 04-roadmap.md               # Runtime-first milestones & exit criteria
│   ├── adrs/                       # One-page Architecture Decision Records
│   └── lld/                        # Per-module Low-Level Design docs + TEMPLATE.md
├── packages/
│   ├── runtime/                    # @tripleu/runtime
│   ├── renderer-pixi/              # @tripleu/renderer-pixi
│   ├── audio-webaudio/             # @tripleu/audio-webaudio
│   └── physics-rapier/             # @tripleu/physics-rapier
├── apps/
│   └── editor/                     # Tauri v2 + React + Ant Design editor
└── examples/
    └── starter-game/               # Living regression fixture & smoke-test game
```

---

## 3. Core Philosophies

1. **Strict logic/visual decoupling:** Enforced at the package boundary (`@tripleu/runtime` vs. `@tripleu/renderer-pixi`) via immutable `RenderSnapshot`s.
2. **Fixed-step determinism:** Simulation runs on fixed `dt = 1 / tickRate` steps with per-tick sampled input, deterministic IDs, and per-entity seeded PRNG. Render FPS never reaches game logic.
3. **Composable scenes:** Every `.u3scene.json` is a reusable node subtree — usable as a level, a complex multi-sprite character, or a reusable screen-space UI widget.
4. **No imposed project folder layout:** The `.u3proj` manifest maps immutable UUIDv4s to relative paths. Users organize folders freely; moving/renaming files updates only the manifest.
5. **Documentation-first AI development:** Every module has a frozen LLD before implementation, strict lint/type rules, and colocated Vitest suites.

---

## 4. Language Roles

| Language | Role | Explicitly Not Used For |
|---|---|---|
| **TypeScript** | `@tripleu/*` packages, Editor UI (React), user game scripts, build/export scripts | — |
| **Rust** | Tauri v2 desktop shell, Tauri game runner wrapper, Rapier2D (via WASM), future native plugins (e.g., `steamworks-rs` post-v1.0) | Core game engine runtime or user game logic |
| **Python** | Optional offline build/CI tooling only (doc checks, fixture generation) — nothing in the engine or editor depends on Python at runtime | Runtime, user scripts, editor |

---

## 5. Naming Conventions

Enforced via ESLint and code review:

- **Files:** `kebab-case.ts` for general modules; `PascalCase.ts` when a file exports a single primary class matching the filename.
- **Test files:** `*.test.ts` colocated alongside the source module.
- **Types / Classes / Interfaces:** `PascalCase`. No `I` prefix (`RenderSnapshot`, not `IRenderSnapshot`).
- **Engine Class Families:**
  - `Entity*` — Spatial world/UI nodes (`Entity`, `EntitySprite`, `Camera`).
  - `CoreSys*` — Logic-only service nodes (`CoreSys`, `CoreSysGrid`, `CoreSysGridSeq`).
  - `Sound*` — Audio nodes (`Sound`, `SoundBasic`, `SoundComplex`).
  - `*Manager` — Runtime singletons/services (`TickRateManager`, `InputManager`, `AudioManager`, `AssetRenderManager`).
  - `*Adapter` / `*Backend` — Swappable runtime seams (`PhysicsAdapter`, `AudioBackend`, `StorageAdapter`, `PlatformAdapter`).
  - `*Api` — Script-facing surfaces inside `ScriptContext` (`InputApi`, `AudioApi`, `SceneApi`, `EventApi`, `TimerApi`, `PhysicsApi`).
- **Events:** `namespace:verb` (`input:keydown`, `audio:trackEnded`, `scene:ready`, `entity:destroyed`, `physics:enter`, `anim:finished`).
- **Asset & Scene IDs:** UUIDv4 strings in `.u3proj`.
- **Project File Extensions:**
  - `.u3proj` — Project manifest (JSON).
  - `.u3scene.json` — Scene / reusable subtree file (JSON).
  - `.u3settings.json` — Local per-user editor preferences (gitignored, not shipped with games).
  - `assets.gen.ts` — Auto-generated typed asset constant map (read-only, regenerated by Editor/CLI).
- **Script Imports:** Standard ES module imports from `@tripleu/runtime` and `assets.gen.ts`. No global `engine` namespace.

---

## 6. Non-Functional Requirements (NFRs)

Every NFR below is a verifiable release gate for v1.0:

| Category | Metric | Target (v1.0) |
|---|---|---|
| **Performance (Desktop)** | Active `EntitySprite` nodes @ 60 ticks/sec & 60 render FPS (mid-range desktop) | ≥ 1,000 sprites (≥ 500 with `SimplePhysicsAdapter` active) |
| **Performance (Mobile)** | Active `EntitySprite` nodes @ 60 ticks/sec & 60 render FPS (mid-range Android Chrome / WebView, WebGL2) | ≥ 300 sprites |
| **Tick Stability** | Configurable `tickRate` range & catch-up cap | `15..240` Hz (default `60`); `maxCatchUpTicks = 5` |
| **Determinism** | Same-build replay accuracy | Byte-identical `RenderSnapshot` stream for identical `(build, seed, InputFrame[])` across 30 / 60 / 144 render FPS |
| **Bundle Size** | `@tripleu/runtime` (min+gzip, zero deps) | ≤ 50 KB |
| **Export Size** | Minimal exported web game (without Rapier) | ≤ 250 KB min+gzip (excluding user assets) |
| **Runtime Targets (Games)** | Supported browsers & WebViews | Modern ES2022 browsers (Chrome, Firefox, Safari, Edge), Android Chrome, iOS Safari, Tauri v2 WebViews |
| **Editor Targets** | Supported desktop OSes | Windows (WebView2), macOS (WKWebView), Linux (WebKitGTK) via Tauri v2 |
| **Autosave** | Interval & backup retention bounds | Interval `30s..3600s` (default `120s`); retention `1..50` backups (default `10`) |
| **Accessibility** | Editor color contrast (Light & Night themes) | WCAG 2.1 AA minimum on all text and interactive controls |
| **Localization** | Fallback chain | Active locale → `en` (zero hardcoded UI copy in React components) |
