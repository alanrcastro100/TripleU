# LLD: Desktop & Steam-Ready Export Pipeline (Tauri v2 Game Runner + Cross-OS CI)

- **Package / App:** `apps/editor` (`apps/editor/src/core/DesktopExportPipeline.ts`, `App.tsx`)
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)
- **Depends On:** [`21-web-export-pipeline.md`](21-web-export-pipeline.md)

---

## 1. Purpose
Extends the universal `WebExportPipeline` with native **Tauri v2 Desktop Installer** (Windows `.msi`/NSIS, Linux `.AppImage`/`.deb`, macOS `.dmg`), **unpacked portable Steam-ready folder** (with SteamPipe VDF templates), and a cross-OS GitHub Actions matrix workflow template — all pure, `ProjectFs`-backed, and testable headlessly in Node Vitest.

## 2. Public API Signatures

```ts
// apps/editor/src/core/DesktopExportPipeline.ts

import type { ProjectManifest, SceneDocument } from "@tripleu/runtime";
import type { ProjectFs } from "./ProjectFs.js";
import type { ScriptBuildBackend } from "./ScriptCompiler.js";
import type { ExportedFileRecord } from "./WebExportPipeline.js";

export type DesktopExportTarget = "desktop-installer" | "steam-portable";
export type DesktopOsTarget = "windows" | "linux" | "macos";

export interface DesktopExportOptions {
  readonly fs: ProjectFs;
  readonly projectDir: string;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly target: DesktopExportTarget;
  /** Target OSes for installer configuration / CI matrix (default: `["windows", "linux", "macos"]`). */
  readonly osTargets?: readonly DesktopOsTarget[];
  /** Optional custom bundle identifier (default: derived from `manifest.name`, e.g. `com.tripleu.mygame`). */
  readonly appIdentifier?: string;
  /** Optional Steam AppID placeholder for `steam-portable` VDF templates (default: `480`). */
  readonly steamAppId?: number;
  /** Output root directory (default: `<projectDir>/dist/desktop` or `<projectDir>/dist/steam-portable`). */
  readonly outDir?: string;
  readonly scriptCompiler?: ScriptBuildBackend;
}

export interface DesktopExportResult {
  readonly target: DesktopExportTarget;
  readonly outDir: string;
  readonly webDir: string;
  readonly files: readonly ExportedFileRecord[];
  readonly totalBytes: number;
  readonly rapierExcluded: boolean;
  readonly warnings: readonly string[];
}

export function sanitizeAppIdentifier(projectName: string): string;
export function generateTauriRunnerConfig(
  manifest: ProjectManifest,
  identifier: string,
  osTargets: readonly DesktopOsTarget[],
): string;
export function generateTauriRunnerCargoToml(manifest: ProjectManifest): string;
export function generateTauriRunnerMainRs(): string;
export function generateCrossOsCiWorkflow(
  manifest: ProjectManifest,
  osTargets: readonly DesktopOsTarget[],
): string;
export function generateSteamPipeVdf(
  manifest: ProjectManifest,
  steamAppId: number,
): { readonly appBuildVdf: string; readonly depotBuildVdf: string };

export function exportDesktopBundle(
  options: DesktopExportOptions,
): Promise<DesktopExportResult>;
```

## 3. Data Structures & State
- **Universal Web Foundation:** `exportDesktopBundle` always calls `exportWebBundle` first into `<outDir>/web/`, inheriting all adapter-stripping (zero Rapier when disabled), editor-metadata stripping, and asset-copying invariants.
- **`desktop-installer` Output Layout (`dist/desktop/`):**
  ```text
  dist/desktop/
    web/                                  # Standalone static Web Bundle
    package.json                          # Tauri v2 CLI runner scripts
    src-tauri/
      Cargo.toml                          # Minimal tauri = "2" game runner crate
      build.rs                            # tauri_build::build()
      tauri.conf.json                     # Window size = viewport, bundle targets per OS
      src/main.rs                         # Thin native WebView host (fullscreen + quit)
    .github/workflows/release-desktop.yml # Cross-OS matrix CI (Windows, Linux, macOS)
  ```
- **`steam-portable` Output Layout (`dist/steam-portable/`):**
  - Includes the full `web/` + `src-tauri/` runner configured with `"bundle": { "active": false }` (unpacked portable binary — no installer) PLUS:
    - `steam_appid.txt`
    - `steampipe/app_build.vdf`
    - `steampipe/depot_build.vdf`
    - `README-STEAMPIPE.md` (concise instructions for building the portable executable and uploading via SteamPipe `steamcmd`).
- **Editor UI (`App.tsx`):**
  - Replaces the single **Export Web** button with an **Export** dropdown menu (`Web (dist/web/)`, `Desktop Installer (Tauri v2)`, `Steam-Ready Folder`) reusing the Export Report modal.

## 4. Invariants
1. **Single source of truth:** Desktop and Steam exports wrap `exportWebBundle` verbatim — never duplicate serialization or adapter-stripping logic.
2. **Valid Tauri v2 config:** `tauri.conf.json` always has valid reverse-DNS `identifier`, window dimensions matching `manifest.settings.viewport`, and `frontendDist: "../web"`.
3. **Zero Rapier leakage:** `rapierExcluded` mirrors `manifest.settings.physics.adapter !== "rapier"`.
4. **Deterministic output:** Identical inputs produce identical generated files and sorted `files[]` records.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| Missing `entrySceneId` or invalid manifest/scenes | `MissingAssetError` / `SchemaValidationError` | Propagated from `exportWebBundle` |
| Invalid `steamAppId` (`<= 0` or non-integer) | `RangeError` | Includes received `steamAppId` |
| Empty `osTargets` array | `RangeError` | `"At least one OS target is required"` |

## 6. Example Usage

```ts
const steamResult = await exportDesktopBundle({
  fs,
  projectDir: "/projects/starter-game",
  manifest,
  scenes,
  target: "steam-portable",
  steamAppId: 480,
});
```

## 7. Non-Goals
- Compiling Rust binaries inside Vitest (Vitest verifies generated Tauri project & SteamPipe artifacts; native compilation runs on host OS with `cargo tauri build` or via the generated GitHub Actions CI matrix).
- `steamworks-rs` SDK integration (post-v1.0 per roadmap).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/DesktopExportPipeline.test.ts`:
- [ ] `sanitizeAppIdentifier` produces valid reverse-DNS identifiers for arbitrary project names.
- [ ] `exportDesktopBundle(target: "desktop-installer")` writes `web/`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` (with `msi`/`nsis`/`appimage`/`deb`/`dmg` targets), `src-tauri/src/main.rs`, `src-tauri/build.rs`, and `.github/workflows/release-desktop.yml`.
- [ ] `exportDesktopBundle(target: "steam-portable")` sets `bundle.active = false` and writes `steam_appid.txt`, `steampipe/app_build.vdf`, `steampipe/depot_build.vdf`, and `README-STEAMPIPE.md`.
- [ ] Preserves `rapierExcluded: true` when `physics.adapter !== "rapier"` and rejects invalid `steamAppId` / empty `osTargets`.
