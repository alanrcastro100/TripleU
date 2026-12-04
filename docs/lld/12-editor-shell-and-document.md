# LLD: Editor Shell, `EditorDocument`, Persistence, Themes & Localization

- **Package / App:** `apps/editor` (Tauri v2 + React + TypeScript + Ant Design)
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md), [`01-contracts.md`](../01-contracts.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)

---

## 1. Purpose
Defines the foundational architecture of `apps/editor`: the Tauri v2 + React + Ant Design desktop shell, the mutable in-memory `EditorDocument` with undo/redo commands, the `ProjectFs` storage seam (backed by Tauri FS in desktop builds and an in-memory adapter in headless Vitest tests), atomic Save & timestamped Autosave (`.tripleu-backups/`), local user settings (`.u3settings.json`), Light/Night WCAG AA Ant Design themes with Lato/Raleway typography, `editor-translations/` localization, and the Welcome / Project Details / Settings screens.

## 2. Public API Signatures

```ts
// apps/editor/src/core/ProjectFs.ts
// Platform seam so all editor core services run headless in Node Vitest.

export interface ProjectFs {
  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  /** Atomic write (temp file + rename on desktop FS). */
  writeTextAtomic(path: string, content: string): Promise<void>;
  copyFile(srcPath: string, destPath: string): Promise<void>;
  moveFile(srcPath: string, destPath: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  mkdir(dirPath: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  listDir(dirPath: string): Promise<readonly string[]>;
}

export class MemoryProjectFs implements ProjectFs {
  // In-memory filesystem for deterministic Vitest tests and browser preview mode.
  constructor(initialFiles?: Readonly<Record<string, string | Uint8Array>>);
  snapshot(): Readonly<Record<string, string>>;
  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  writeTextAtomic(path: string, content: string): Promise<void>;
  copyFile(srcPath: string, destPath: string): Promise<void>;
  moveFile(srcPath: string, destPath: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  mkdir(dirPath: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  listDir(dirPath: string): Promise<readonly string[]>;
}
```

```ts
// apps/editor/src/core/EditorDocument.ts

import type { ProjectManifest, SceneDocument } from "@tripleu/runtime";

export interface EditorCommand {
  readonly label: string;
  apply(state: EditorDocumentState): EditorDocumentState;
  revert(state: EditorDocumentState): EditorDocumentState;
}

export interface EditorDocumentState {
  readonly projectDir: string;
  readonly manifestPath: string;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly activeSceneId: string;
  readonly dirtyManifest: boolean;
  readonly dirtySceneIds: readonly string[];
}

export class EditorDocument {
  constructor(initial: EditorDocumentState, maxHistory?: number);

  get state(): EditorDocumentState;
  get isDirty(): boolean;
  get canUndo(): boolean;
  get canRedo(): boolean;

  /** Executes a command, pushes it to undo history, clears redo stack, and notifies listeners. */
  execute(command: EditorCommand): void;
  undo(): boolean;
  redo(): boolean;

  /** Clears dirty flags after a successful save. */
  markSaved(): void;

  subscribe(listener: (state: EditorDocumentState) => void): () => void;
}
```

```ts
// apps/editor/src/core/ProjectPersistence.ts

import type { ViewportConfig } from "@tripleu/runtime";
import type { EditorDocument } from "./EditorDocument.js";
import type { ProjectFs } from "./ProjectFs.js";

export interface CreateProjectOptions {
  readonly projectDir: string;
  readonly name: string;
  readonly tickRate?: number; // Default: 60
  readonly viewport?: ViewportConfig;
  readonly seed?: number;
}

export class ProjectPersistence {
  constructor(fs: ProjectFs);

  /**
   * Scaffolds a new project: `<name>.u3proj`, `scenes/main.u3scene.json`,
   * `assets.gen.ts`, and strict no-DOM `tsconfig.json`.
   */
  createProject(options: CreateProjectOptions): Promise<EditorDocument>;

  /** Loads and validates `.u3proj` and all referenced `.u3scene.json` files. */
  openProject(manifestPath: string): Promise<EditorDocument>;

  /** Atomically writes formatted deterministic JSON for dirty manifest and scenes. */
  saveProject(doc: EditorDocument): Promise<void>;

  /**
   * Writes timestamped plain-JSON copies into `<projectDir>/.tripleu-backups/`
   * and prunes oldest backup sets beyond `retentionCount`.
   */
  writeAutosaveBackup(
    doc: EditorDocument,
    retentionCount: number,
    timestampIso?: string,
  ): Promise<string>;
}
```

```ts
// apps/editor/src/core/EditorSettings.ts

export type EditorThemeMode = "light" | "night";

export interface EditorSettings {
  readonly theme: EditorThemeMode;
  readonly locale: string;            // Default: "en"
  readonly autosaveIntervalSec: number; // [30, 3600], default: 120
  readonly backupRetentionCount: number; // [1, 50], default: 10
  readonly externalEditorCommand: string; // Default: "code"
  readonly autoRestartOnScriptChange: boolean; // Default: false
  readonly recentProjects: readonly string[]; // Manifest paths, newest first (max 10)
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings;

export function parseEditorSettings(raw: unknown): EditorSettings;
```

```ts
// apps/editor/src/i18n/i18n.ts

export type TranslationBundle = Readonly<Record<string, string>>;

export class EditorI18n {
  constructor(
    bundles: Readonly<Record<string, TranslationBundle>>,
    initialLocale?: string,
    onMissingKey?: (key: string, locale: string) => void,
  );

  get locale(): string;
  setLocale(locale: string): void;
  getAvailableLocales(): readonly string[];

  /**
   * Tag-based lookup with fallback chain: `activeLocale -> "en" -> rawKey`.
   * Supports `{param}` interpolation.
   */
  t(key: string, params?: Readonly<Record<string, string | number>>): string;
}
```

```ts
// apps/editor/src/theme/themes.ts

import type { ThemeConfig } from "antd";
import type { EditorThemeMode } from "../core/EditorSettings.js";

export const LIGHT_THEME: ThemeConfig;
export const NIGHT_THEME: ThemeConfig;
export function getAntdTheme(mode: EditorThemeMode): ThemeConfig;
```

## 3. Data Structures & State
- **Pure core vs. React UI separation:**
  - `apps/editor/src/core/` holds `ProjectFs`, `EditorDocument`, `ProjectPersistence`, `EditorSettings`, and `AutosaveScheduler` — zero React, Ant Design, or Tauri imports so everything is tested in Node Vitest.
  - `apps/editor/src/i18n/` holds `EditorI18n` and `editor-translations/en.json` (plus sample secondary locale e.g. `es.json` / `pt-BR.json` to exercise fallback).
  - `apps/editor/src/theme/` defines Ant Design `ThemeConfig` tokens with **Lato** (`fontFamily`) and **Raleway** (`fontFamilyHeading` / heading CSS) and WCAG 2.1 AA contrast-verified palettes:
    - **Light theme:** Darker, grounded slate/charcoal text and borders on soft neutral surfaces for strong visual hierarchy.
    - **Night theme:** First-class dark slate canvas (`#0f141b` / `#161d27`) with bright, high-legibility accents (`#66b3ff`, `#f0f6fc` text — contrast ≥ 4.5:1 for normal text and ≥ 3:1 for large text/controls).
  - `apps/editor/src/tauri/TauriProjectFs.ts` implements `ProjectFs` via `@tauri-apps/plugin-fs` (and gracefully falls back to `MemoryProjectFs` when running `vite` in a regular browser during UI dev).
- **Autosave backup structure:**
  - `<projectDir>/.tripleu-backups/<YYYYMMDD-HHmmss>/` containing `project.u3proj` and `<sceneId>.u3scene.json` (plain formatted JSON).
  - After writing a backup directory, `writeAutosaveBackup` lists `.tripleu-backups/`, sorts directory names lexicographically (ISO timestamp order), and removes the oldest entries exceeding `retentionCount`.
- **Top-level screens (v0.3):**
  - **Welcome:** Create New Project, Open `.u3proj`, Recent Projects list, Settings button.
  - **Project Details:** Edit project name, `tickRate` (`15..240`), `maxCatchUpTicks`, viewport (`width`, `height`, `scaleMode`, `pixelArt`), Physics Adapter (`none` / `simple` / `rapier`), Audio Buses table (add/remove/rename, `volume`, `maxConcurrent`, `onOverflow`), read-only `seed` with explicit "Reset Seed" determinism confirmation modal.
  - **Scene Editor / File Manager / Scripts / Play-in-Editor:** Covered in LLDs 13, 14, and 15.
  - **Settings Modal/Screen:** Autosave interval (`30..3600s`), backup retention (`1..50`), theme (`light`/`night`), locale, external editor command, auto-restart on script change.

## 4. Invariants
1. **Zero game logic in Editor:** `apps/editor` never implements simulation math, physics, or runtime tick scheduling; it edits JSON contracts and delegates simulation to `@tripleu/runtime`.
2. **Deterministic JSON serialization:** `saveProject` writes 2-space indented JSON with trailing newline so `.u3proj` and `.u3scene.json` diffs stay clean.
3. **Atomic saves:** `writeTextAtomic` writes to a `.tmp` sibling and renames so crashes mid-write never corrupt project files.
4. **Settings isolation:** `.u3settings.json` is strictly per-user/local and is never referenced by `.u3proj` or exported games.
5. **Bounded settings:** `autosaveIntervalSec` is clamped/validated to `[30, 3600]` and `backupRetentionCount` to `[1, 50]`.
6. **Zero hardcoded UI strings:** Every user-facing label in React components goes through `i18n.t(key)` with `locale → "en" → rawKey` fallback.
7. **Undo/Redo consistency:** Every edit to `manifest` or any `SceneDocument` flows through `EditorDocument.execute(cmd)`, ensuring `undo()` followed by `redo()` restores exact state.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `openProject` encounters invalid `.u3proj` or `.u3scene.json` | `SchemaValidationError` | Propagated from `@tripleu/runtime` with exact `jsonPath` |
| `openProject` references a missing scene file | `Error` | Includes missing scene path and `sceneId` |
| `createProject` targets a directory that already contains a `.u3proj` | `Error` | `"Project already exists in target directory"` |
| `parseEditorSettings` receives out-of-range autosave/retention | Clamped / `RangeError` | Clamps to `[30, 3600]` and `[1, 50]` on load; UI enforces exact bounds |
| Missing translation key in active locale & `"en"` | Non-throwing fallback | Returns raw key and invokes `onMissingKey(key, locale)` warning |

## 6. Example Usage

```ts
const fs = new MemoryProjectFs();
const persistence = new ProjectPersistence(fs);

const doc = await persistence.createProject({
  projectDir: "/projects/my-game",
  name: "My Game",
  tickRate: 60,
});

await persistence.saveProject(doc);
await persistence.writeAutosaveBackup(doc, 10, "2026-12-04T10-00-00");
```

## 7. Non-Goals
- Object Editor spritesheet/animation/audio-state authoring (v0.5 / v0.6).
- `SceneInstance` drag-drop & override revert UX (v0.4).
- Export Pipeline (`dist/web/`, Tauri desktop installers, Steam-ready folder — v0.6 / v0.8).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/` and `apps/editor/src/i18n/`:
- [ ] `EditorDocument` executes commands, tracks `dirtyManifest` / `dirtySceneIds`, and accurately performs `undo()` / `redo()` with history cap.
- [ ] `ProjectPersistence.createProject` writes valid `.u3proj`, entry `.u3scene.json`, `assets.gen.ts`, and no-DOM `tsconfig.json` that pass `@tripleu/runtime` parsers.
- [ ] `ProjectPersistence.saveProject` writes only dirty files atomically and clears dirty flags.
- [ ] `ProjectPersistence.writeAutosaveBackup` writes timestamped backups into `.tripleu-backups/` and prunes oldest backups beyond `retentionCount`.
- [ ] `parseEditorSettings` defaults missing fields and clamps out-of-range `autosaveIntervalSec` / `backupRetentionCount`.
- [ ] `EditorI18n` resolves `selectedLocale → en → rawKey`, interpolates `{params}`, and notifies `onMissingKey` when falling back to raw key.
