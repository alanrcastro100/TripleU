# LLD: Web Export Pipeline (`dist/web/` Static Bundle Generator & Editor Export UI)

- **Package / App:** `apps/editor` (`apps/editor/src/core/WebExportPipeline.ts`, `App.tsx`, `ProjectDetailsPanel.tsx`)
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md), [`01-contracts.md`](../01-contracts.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)
- **Depends On:** [`12-editor-shell-and-document.md`](12-editor-shell-and-document.md), [`15-editor-scripts-and-play-in-editor.md`](15-editor-scripts-and-play-in-editor.md)

---

## 1. Purpose
Implements the **Web Export Pipeline** that packages a TripleU project into a standalone, static, mobile-browser-playable `dist/web/` directory (zero unused adapters, editor metadata stripped, responsive viewport + touch/gesture-unlock ready) and wires one-click **Export Web** into the Editor UI with a structured export report.

## 2. Public API Signatures

```ts
// apps/editor/src/core/WebExportPipeline.ts
// Pure Node-testable export service backed by ProjectFs (zero DOM/Tauri imports).

import type { ProjectManifest, SceneDocument } from "@tripleu/runtime";
import type { ProjectFs } from "./ProjectFs.js";
import type { ScriptBuildBackend } from "./ScriptCompiler.js";

export interface WebExportOptions {
  readonly fs: ProjectFs;
  readonly projectDir: string;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  /** Output directory path (default: `<projectDir>/dist/web`). */
  readonly outDir?: string;
  /** Optional script compiler backend to bundle user `.ts` scripts into `scripts.bundle.js`. */
  readonly scriptCompiler?: ScriptBuildBackend;
  /** Optional custom runtime bundle URL/path referenced by generated `index.html` / `main.js`. */
  readonly runtimeImportSpecifiers?: {
    readonly runtime?: string;
    readonly renderer?: string;
    readonly audio?: string;
  };
}

export interface ExportedFileRecord {
  readonly relativePath: string;
  readonly bytes: number;
}

export interface WebExportResult {
  readonly outDir: string;
  readonly files: readonly ExportedFileRecord[];
  readonly totalBytes: number;
  readonly physicsAdapter: "none" | "simple" | "rapier";
  /** True whenever Rapier WASM/JS was excluded from the export (always true for "none" | "simple"). */
  readonly rapierExcluded: boolean;
  readonly warnings: readonly string[];
}

/**
 * Strips `"editor"` metadata objects recursively from a SceneDocument for compact exports.
 */
export function stripEditorMetadata(scene: SceneDocument): SceneDocument;

/**
 * Generates mobile-ready, responsive `index.html` with viewport lock, `touch-action: none`,
 * and module bootstrap loading `main.js`.
 */
export function generateWebIndexHtml(manifest: ProjectManifest): string;

/**
 * Generates tree-shaken `main.js` bootstrap importing ONLY the configured physics adapter
 * (`NullPhysicsAdapter` for `"none"`, `SimplePhysicsAdapter` for `"simple"` — zero Rapier
 * imports when `physics.adapter !== "rapier"`), `@tripleu/renderer-pixi`, and `@tripleu/audio-webaudio`.
 */
export function generateWebBootstrapJs(
  manifest: ProjectManifest,
  options?: {
    readonly hasScriptsBundle?: boolean;
    readonly runtimeImportSpecifiers?: WebExportOptions["runtimeImportSpecifiers"];
  },
): string;

/**
 * Exports a validated TripleU project into a standalone static `dist/web/` directory.
 */
export function exportWebBundle(options: WebExportOptions): Promise<WebExportResult>;
```

## 3. Data Structures & State
- **Exported `dist/web/` Directory Structure:**
  ```text
  dist/web/
    index.html            # Responsive desktop + mobile viewport, touch-action: none
    main.js               # Tree-shaken runtime bootstrap (conditional adapter imports)
    project.u3proj        # Validated project manifest (minified JSON)
    scenes/<relPath>      # Validated scenes with "editor" metadata stripped
    assets/<relPath>      # Binary assets copied from projectDir
    scripts.bundle.js     # Compiled ESM user scripts (only emitted when scripts exist)
  ```
- **Conditional Adapter Exclusion (ADR-006):**
  - `generateWebBootstrapJs` checks `manifest.settings.physics.adapter`:
    - `"none"` → imports `NullPhysicsAdapter` from `@tripleu/runtime`; zero `SimplePhysicsAdapter`, zero `@tripleu/physics-rapier`.
    - `"simple"` → imports `SimplePhysicsAdapter` from `@tripleu/runtime`; zero `@tripleu/physics-rapier`.
    - `"rapier"` → emits warning in v0.6 (Rapier adapter ships in v0.7) and falls back to `NullPhysicsAdapter` without referencing nonexistent Rapier bytes.
- **Mobile & Browser Readiness in Generated `index.html` + `main.js`:**
  - `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />`
  - Fullscreen flex container with `touch-action: none; user-select: none; overflow: hidden;`
  - Unified pointer events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) forwarded to `engine.input.handlePointerEvent(...)` using `renderer.clientToViewport(e.clientX, e.clientY)` so both mouse and multi-touch work identically.
  - `WebAudioBackend` instantiated with `manifest.settings.audio?.buses`, automatically unlocking `AudioContext` on first pointer/touch/key gesture.
  - Fixed-step `requestAnimationFrame` loop calling `engine.advance(dtSec)` and `renderer.render(prevSnapshot, currSnapshot, engine.clock.alpha)`.
- **Asset Copying & Missing Asset Handling:**
  - Iterates `Object.entries(manifest.assets)` and copies each binary file from `<projectDir>/<entry.path>` into `<outDir>/<entry.path>` via `ProjectFs.readBinary` + write (or records a non-fatal warning if a binary file is missing on disk in `MemoryProjectFs` test runs).
- **Editor UI Integration:**
  - Adds an **Export Web** button in the top toolbar (and Project Details panel) in `apps/editor/src/App.tsx`.
  - Clicking **Export Web** runs `exportWebBundle(...)` against the in-memory `EditorDocument` (no forced save required) and displays an Ant Design Modal with the `WebExportResult` (output directory, file count, total KB, adapter summary, Rapier exclusion badge, and warnings).

## 4. Invariants
1. **Zero unused adapters:** Generated `main.js` for `physics.adapter === "none"` contains neither `SimplePhysicsAdapter` nor `rapier`; for `"simple"` it contains zero `rapier` references.
2. **Editor metadata stripped:** Exported `.u3scene.json` files never contain `"editor": { ... }` blocks.
3. **Standalone static serving:** `dist/web/` uses relative URLs (`./project.u3proj`, `./main.js`, `./scenes/...`) so it runs from any static HTTP server (`npx serve dist/web`, itch.io, GitHub Pages, Netlify).
4. **Bundle size budget (v0.6 Exit Criterion 2):** Production web bundle for `examples/starter-game` (excluding user assets) stays ≤ 250 KB min+gzip.
5. **Deterministic output:** Re-running `exportWebBundle` on the same `EditorDocument` produces identical file contents and sorted file lists.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `manifest.entrySceneId` missing from `scenes` | `MissingAssetError` | Includes `entrySceneId` |
| `scriptCompiler.compile()` fails with diagnostics (`ok === false`) | `Error` | Includes diagnostic count and first error message |
| Invalid `manifest` or `scene` schema | `SchemaValidationError` | Exact JSON path |

## 6. Example Usage

```ts
const result = await exportWebBundle({
  fs,
  projectDir: doc.state.projectDir,
  manifest: doc.state.manifest,
  scenes: doc.state.scenes,
  scriptCompiler,
});
// result.outDir === "<projectDir>/dist/web"
// result.rapierExcluded === true
```

## 7. Non-Goals
- Native desktop installers (`.msi`, `.AppImage`, `.dmg`) and portable Steam-ready folders (v0.8).
- Conditional `@tripleu/physics-rapier` WASM bundling (v0.7).
- Android/iOS Tauri Mobile APK/AAB packaging (post-v1.0).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/WebExportPipeline.test.ts`:
- [ ] `stripEditorMetadata` recursively removes `"editor"` fields while preserving all runtime node fields and `SceneInstance` overrides.
- [ ] `generateWebBootstrapJs` omits `SimplePhysicsAdapter` when `physics.adapter === "none"` and omits all `rapier` references when `physics.adapter !== "rapier"`.
- [ ] `generateWebIndexHtml` includes mobile viewport meta, `touch-action: none`, and module script entry `./main.js`.
- [ ] `exportWebBundle` writes `index.html`, `main.js`, `project.u3proj`, stripped `.u3scene.json` files, copied binary assets, and optional `scripts.bundle.js` into `dist/web/`, returning accurate byte counts.
- [ ] `exportWebBundle` fails loudly with `MissingAssetError` if `entrySceneId` is missing or if script compilation reports errors.
- [ ] **v0.6 Exit Criterion 2:** Verified production build size of `examples/starter-game` web bundle is ≤ 250 KB min+gzip (excluding user assets).
