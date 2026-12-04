# LLD: External Scripts Workflow (`esbuild` Watcher + Diagnostics) & Play-in-Editor

- **Package / App:** `apps/editor`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)

---

## 1. Purpose
Implements the external TypeScript script workflow (template creation, opening in external IDE, `esbuild` compilation + determinism diagnostics) and isolated **Play-in-Editor** execution (serializing the in-memory `EditorDocument` without forcing disk save, mounting a fresh `@tripleu/runtime` + `@tripleu/renderer-pixi` + `@tripleu/audio-webaudio` instance, pause/single-tick stepping, console output, and a *"Scripts updated — Restart"* banner on script changes).

## 2. Public API Signatures

```ts
// apps/editor/src/core/ScriptCompiler.ts

export type DiagnosticSeverity = "error" | "warning";

export interface ScriptDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
}

export interface CompiledScriptsResult {
  readonly ok: boolean;
  /** ESM bundle code exporting `scripts: Record<string, ScriptConstructor>` when ok === true. */
  readonly bundleCode: string | null;
  readonly diagnostics: readonly ScriptDiagnostic[];
  readonly buildId: number;
}

/**
 * Pure static determinism analyzer over user script source text.
 * Reports errors for forbidden globals/APIs (`Math.random`, `Date.now`,
 * `performance.now`, `window`, `document`, `setTimeout`, `setInterval`,
 * `crypto.randomUUID`).
 */
export function checkScriptDeterminism(
  filePath: string,
  source: string,
): readonly ScriptDiagnostic[];

/**
 * Generates starter TypeScript source for a new `Script<EntitySprite>` class.
 */
export function generateScriptTemplate(className: string): string;

export interface ScriptBuildBackend {
  /** Compiles all registered scripts in the project into a single ESM module string. */
  compile(
    projectDir: string,
    scripts: Readonly<Record<string, { readonly key: string; readonly path: string }>>,
  ): Promise<CompiledScriptsResult>;
}
```

```ts
// apps/editor/src/core/ScriptManagerService.ts

import type { EditorDocument } from "./EditorDocument.js";
import type { ProjectFs } from "./ProjectFs.js";
import type { CompiledScriptsResult, ScriptBuildBackend } from "./ScriptCompiler.js";

export interface CreateScriptOptions {
  /** Class name in PascalCase (e.g. `"PlayerController"`). */
  readonly className: string;
  /** Target relative path (e.g. `"scripts/player-controller.ts"`). */
  readonly relPath: string;
  readonly uuid?: string;
}

export class ScriptManagerService {
  constructor(
    fs: ProjectFs,
    doc: EditorDocument,
    compiler: ScriptBuildBackend,
  );

  /**
   * Creates a `.ts` script from template, registers its UUID in `.u3proj`,
   * and regenerates `assets.gen.ts`.
   */
  createScript(options: CreateScriptOptions): Promise<{ readonly scriptId: string; readonly relPath: string }>;

  /** Runs determinism checks + esbuild compile across all registered scripts. */
  rebuildAll(): Promise<CompiledScriptsResult>;

  /** Latest compilation result (for Diagnostics panel & Play-in-Editor). */
  get lastResult(): CompiledScriptsResult | null;

  /** Notifies listeners whenever a rebuild finishes (used to trigger Play-in-Editor Restart banner). */
  onBuildComplete(listener: (result: CompiledScriptsResult) => void): () => void;
}
```

```ts
// apps/editor/src/core/PlaySession.ts

import type {
  AudioBackend,
  Engine,
  ProjectManifest,
  RenderSnapshot,
  SceneDocument,
  ScriptConstructor,
} from "@tripleu/runtime";

export interface PlayConsoleEntry {
  readonly tick: number;
  readonly level: "log" | "error";
  readonly message: string;
}

export interface PlaySessionOptions {
  /** Deep-cloned in-memory snapshot of EditorDocument state (never mutated). */
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly entrySceneId: string;
  readonly scripts: Readonly<Record<string, ScriptConstructor>>;
  readonly audioBackend?: AudioBackend;
  readonly onSnapshot?: (prev: RenderSnapshot | null, curr: RenderSnapshot, alpha: number) => void;
  readonly onConsole?: (entry: PlayConsoleEntry) => void;
  readonly onError?: (err: Error) => void;
}

export class PlaySession {
  readonly engine: Engine;

  constructor(options: PlaySessionOptions);

  get paused(): boolean;
  get running(): boolean;
  get scriptsStale(): boolean;

  /** Marks active play session stale when ScriptManagerService emits a newer build. */
  markScriptsStale(): void;

  pause(): void;
  resume(): void;

  /** Advances real-time host delta when unpaused. */
  advanceFrame(dtSec: number): void;

  /** Advances exactly 1 deterministic tick (works while paused for frame-by-frame debugging). */
  stepSingleTick(): RenderSnapshot | null;

  /** Disposes Engine, audio, and listeners cleanly. */
  dispose(): void;
}
```

## 3. Data Structures & State
- **In-memory serialization for Play-in-Editor:**
  - When the user clicks **Play**, the Editor deep-clones `doc.state.manifest` and `doc.state.scenes` (via `structuredClone`) and validates them with `parseProjectManifest` / `parseSceneDocument` — **no forced save-to-disk** is required.
  - `manifest.settings.physics.adapter` controls physics initialization (`"simple"` → `SimplePhysicsAdapter`, `"none"` → `NullPhysicsAdapter`; `"rapier"` is not loaded in v0.3).
- **`esbuild` compilation & module loading:**
  - In Tauri desktop builds, a Rust Tauri command (or bundled sidecar/Node helper) runs `esbuild` over a generated virtual entry file importing every registered `script.path` as default export and mapping `{ [scriptId]: DefaultExport }`, marking `@tripleu/runtime` as external (resolved via import map / injected runtime bridge in the Editor WebView).
  - In browser/test mode, `ScriptBuildBackend` can be backed by `esbuild-wasm` or an injected test compiler.
  - Compiled ESM bundle is loaded via `URL.createObjectURL(new Blob([code], { type: "text/javascript" }))` and `import(/* @vite-ignore */ blobUrl)`, with `URL.revokeObjectURL(blobUrl)` called immediately after module evaluation / on `PlaySession.dispose()`.
- **External IDE launch:**
  - Tauri shell command `open_in_external_editor(file_path, editor_cmd)` spawns the configured external editor (`settings.externalEditorCommand`, default `"code"`, falling back to OS default opener).
- **Script change banner (US-SC4):**
  - File watcher (Tauri `notify` watcher on `<projectDir>/**/*.ts`) debounces file changes (`150ms`) and calls `ScriptManagerService.rebuildAll()`.
  - If a `PlaySession` is active when a rebuild succeeds:
    - If `settings.autoRestartOnScriptChange === true`, automatically disposes and restarts `PlaySession`.
    - Otherwise calls `playSession.markScriptsStale()`, displaying a non-blocking *"Scripts updated — Restart"* Ant Design banner with a one-click **Restart** button.
- **Diagnostics panel:**
  - Lists `ScriptDiagnostic[]` with severity icon, `file:line:column` (clicking opens file in external editor), rule code, and message. Play is blocked with a clear banner if any `"error"` diagnostic exists.

## 4. Invariants
1. **Complete runtime isolation:** `PlaySession` owns a brand-new `Engine` instance fed deep-cloned JSON contracts. Stopping Play Mode disposes `Engine`, `AssetRenderManager`, and `WebAudioBackend` — zero state leaks back into `EditorDocument`.
2. **No forced save on Play:** Unsaved edits in `EditorDocument` are immediately reflected in Play-in-Editor.
3. **No mid-tick hot-reload:** Script changes never patch live `Script` instances mid-simulation; they surface the Restart banner (or cleanly restart the session).
4. **Determinism lint enforcement:** `checkScriptDeterminism` flags `Math.random`, `Date.now`, `performance.now`, `window`, `document`, `setTimeout`, `setInterval`, and `crypto.randomUUID` with exact 1-based line and column numbers.
5. **Runtime error containment:** Uncaught exceptions thrown inside user scripts during `advanceFrame` / `stepSingleTick` pause the `PlaySession`, log to the Play Console, and never crash the Editor shell.
6. **Single-tick stepping:** `stepSingleTick()` advances exactly 1 tick while paused and emits the resulting `RenderSnapshot`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| User script contains syntax/type/determinism error | `CompiledScriptsResult.ok === false` | Populates `diagnostics[]` with file, line, column, message; blocks Play start |
| Uncaught error inside user script `onReady` / `onTick` | Caught by `PlaySession` | Pauses session, emits `PlayConsoleEntry(level: "error")`, invokes `onError` |
| `createScript` with invalid PascalCase `className` | `RangeError` | `"Script className must be a valid PascalCase identifier"` |
| `createScript` target path already exists | `Error` | Includes existing path |

## 6. Example Usage

```ts
const session = new PlaySession({
  manifest: structuredClone(doc.state.manifest),
  scenes: structuredClone(doc.state.scenes),
  entrySceneId: doc.state.activeSceneId,
  scripts: loadedScriptConstructors,
  onSnapshot: (prev, curr, alpha) => playRenderer.render(prev, curr, alpha),
  onConsole: (entry) => appendConsoleLine(entry),
});

session.pause();
session.stepSingleTick(); // Deterministic single-tick inspection
session.dispose();
```

## 7. Non-Goals
- Built-in Monaco/CodeMirror code editor tab (v1.0 uses external IDE workflow per ADR-004).
- Stateful mid-tick script hot-reload (explicitly deferred post-v1.0).
- Rapier WASM conditional loading in Play-in-Editor (v0.7).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/ScriptCompiler.test.ts` and `apps/editor/src/core/PlaySession.test.ts`:
- [ ] `checkScriptDeterminism` detects `Math.random()`, `Date.now()`, `performance.now()`, `window`, `document`, `setTimeout`, and `crypto.randomUUID()` with accurate 1-based line/column numbers and passes clean scripts with zero diagnostics.
- [ ] `ScriptManagerService.createScript` writes a valid template `.ts` file, registers its UUID in `.u3proj`, and regenerates `assets.gen.ts`.
- [ ] `PlaySession` runs from in-memory `EditorDocument` JSON without modifying `EditorDocument`, supports `pause()` / `resume()` / `stepSingleTick()`, and captures `ctx.log()` into `PlayConsoleEntry`.
- [ ] `PlaySession` catches uncaught exceptions thrown by a faulty user script, pauses cleanly, and reports the error without crashing.
- [ ] `PlaySession.markScriptsStale()` flips `scriptsStale` to `true` when `ScriptManagerService` completes a rebuild during play.
- [ ] `PlaySession.dispose()` cleanly disposes the underlying `Engine` and audio backend.
