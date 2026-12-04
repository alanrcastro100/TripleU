# LLD: Editor File Manager, UUID Asset Operations & `assets.gen.ts` Generator

- **Package / App:** `apps/editor`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)

---

## 1. Purpose
Implements the Editor's UUID-based File Manager (`AssetManagerService`), reference-checked asset deletion, move/rename without breaking scene references, and deterministic `assets.gen.ts` code generation. Satisfies the v0.3 exit criterion: *"Renaming an asset in File Manager preserves all scene references and updates `assets.gen.ts`."*

## 2. Public API Signatures

```ts
// apps/editor/src/core/assets-gen.ts

import type { ProjectManifest } from "@tripleu/runtime";

/**
 * Generates deterministic, sorted TypeScript source for `assets.gen.ts`
 * from `manifest.assets`, `manifest.scenes`, and `manifest.scripts`.
 */
export function generateAssetsGenTs(manifest: ProjectManifest): string;

/**
 * Derives a valid, unique dot-separated logical key (e.g. `"textures.playerIdle"`)
 * from an asset category and filename, appending numeric suffixes on collision.
 */
export function deriveUniqueAssetKey(
  category: "textures" | "audio" | "fonts" | "scenes" | "scripts",
  fileName: string,
  existingKeys: ReadonlySet<string>,
): string;
```

```ts
// apps/editor/src/core/asset-references.ts

import type { SceneDocument } from "@tripleu/runtime";

export interface AssetReference {
  readonly sceneId: string;
  readonly sceneName: string;
  readonly nodeId: string;
  readonly nodeName: string;
  readonly field: "assetId" | "fontAssetId" | "scriptId" | "instanceOf";
}

/**
 * Scans all provided SceneDocuments for every reference to `uuid`.
 * Returned list is deterministically sorted by `(sceneId, nodeId, field)`.
 */
export function findAssetReferences(
  uuid: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): readonly AssetReference[];
```

```ts
// apps/editor/src/core/AssetManagerService.ts

import type { AssetEntry, AssetType } from "@tripleu/runtime";
import type { EditorDocument } from "./EditorDocument.js";
import type { ProjectFs } from "./ProjectFs.js";
import type { AssetReference } from "./asset-references.js";

export interface ImportAssetOptions {
  /** Absolute source path on disk (copied into project) OR relative path already inside project. */
  readonly sourcePath: string;
  /** Target relative path inside projectDir (e.g. `"art/player.png"`). */
  readonly targetRelPath: string;
  readonly type: AssetType;
  /** Optional explicit logical key; auto-derived if omitted. */
  readonly key?: string;
  /** Optional deterministic UUID generator override (defaults to `crypto.randomUUID()`). */
  readonly uuid?: string;
}

export interface RenameMoveAssetOptions {
  readonly assetId: string;
  /** New relative path inside projectDir (e.g. `"art/characters/hero.png"`). */
  readonly newRelPath: string;
  /** Optional updated logical key (e.g. `"textures.hero"`). */
  readonly newKey?: string;
}

export interface DeleteAssetResult {
  readonly deleted: boolean;
  readonly references: readonly AssetReference[];
}

export class AssetManagerService {
  constructor(fs: ProjectFs, doc: EditorDocument);

  /**
   * Copies/imports an asset file into the project, registers its immutable UUIDv4
   * in `.u3proj` via an undoable EditorDocument command, and regenerates `assets.gen.ts`.
   */
  importAsset(options: ImportAssetOptions): Promise<{ readonly assetId: string; readonly entry: AssetEntry }>;

  /**
   * Moves/renames an asset file on disk, updates `path` (and optional `key`) in `.u3proj`
   * WITHOUT modifying any `.u3scene.json` file, and regenerates `assets.gen.ts`.
   */
  renameOrMoveAsset(options: RenameMoveAssetOptions): Promise<AssetEntry>;

  /** Returns all scene references to an asset UUID before deletion. */
  getReferences(assetId: string): readonly AssetReference[];

  /**
   * Deletes an asset from `.u3proj` (and optionally removes the file on disk).
   * If `force === false` and references exist, does NOT delete and returns the reference list.
   * If `force === true`, deletes the manifest entry and regenerates `assets.gen.ts` while
   * leaving scene nodes intact (rendering `missing-texture` placeholder in Editor).
   */
  deleteAsset(
    assetId: string,
    opts?: { readonly force?: boolean; readonly removeFile?: boolean },
  ): Promise<DeleteAssetResult>;

  /** Writes regenerated `assets.gen.ts` to `<projectDir>/assets.gen.ts`. */
  syncAssetsGen(): Promise<void>;
}
```

## 3. Data Structures & State
- **Asset key tree builder (`generateAssetsGenTs`):**
  - Collects `(key, uuid)` pairs from `manifest.assets`, `manifest.scenes`, and `manifest.scripts`.
  - Splits each `key` on `.` (`"textures.player"` → `Assets.textures.player = "<uuid>"`), sorts keys lexicographically at every nesting level so output is 100% deterministic.
  - Emits:
    ```ts
    // AUTO-GENERATED — DO NOT EDIT. Regenerated from project.u3proj.
    export const Assets = {
      audio: { ... },
      scenes: { ... },
      scripts: { ... },
      textures: { ... },
    } as const;
    ```
- **Drag-and-drop payload (`FileManagerPanel` → `SceneViewport`):**
  - Standardized MIME payload `application/x-tripleu-asset` containing JSON `{ assetId: string, assetType: AssetType, key: string }`.
- **Supported file extensions on import:**
  - `texture`: `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`
  - `audio`: `.ogg`, `.mp3`, `.wav`, `.m4a`
  - `font`: `.ttf`, `.otf`, `.woff2`
  - `bitmapFont`: `.fnt`, `.xml`

## 4. Invariants
1. **UUID immutability:** Once assigned on import, an asset's UUID never changes on rename, move, or key edit.
2. **Zero scene rewrites on move/rename:** `renameOrMoveAsset` mutates only `manifest.assets[assetId]` (`path` and optional `key`) and regenerates `assets.gen.ts`. No `.u3scene.json` file is modified or marked dirty.
3. **Unique keys:** No two entries across `assets`, `scenes`, and `scripts` may share the same dot-separated `key`, and no key may be a prefix of another key (e.g. `"textures.hero"` and `"textures.hero.idle"` cannot coexist in the generated object).
4. **Reference-checked deletion:** Deleting a referenced asset requires explicit confirmation (`force: true`) after presenting the exact list of referencing scenes and nodes. Confirmed deletion leaves scenes intact so users can reassign or undo without data loss.
5. **Deterministic `assets.gen.ts`:** Identical manifests always produce byte-identical `assets.gen.ts` output.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `importAsset` with duplicate or prefix-conflicting `key` | `Error` | Includes conflicting key |
| `renameOrMoveAsset` with unknown `assetId` | `Error` | `"Asset not found in manifest: <assetId>"` |
| `renameOrMoveAsset` target path already occupied by another asset | `Error` | Includes target path |
| `key` contains invalid JS identifier segments | `Error` | `"Asset key segment must be a valid TypeScript identifier"` |

## 6. Example Usage

```ts
const assets = new AssetManagerService(fs, doc);

const { assetId } = await assets.importAsset({
  sourcePath: "/downloads/hero.png",
  targetRelPath: "art/hero.png",
  type: "texture",
});

// Later, user renames file and updates logical key:
await assets.renameOrMoveAsset({
  assetId,
  newRelPath: "art/characters/player.png",
  newKey: "textures.player",
});
// All SceneDocuments referencing `assetId` remain untouched; `assets.gen.ts` is updated.
```

## 7. Non-Goals
- Automatic sprite-atlas packing or image compression on import.
- Git integration or binary asset LFS tracking.
- Dragging `.u3scene.json` onto the viewport to create `SceneInstance` (v0.4).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/AssetManagerService.test.ts`:
- [ ] `generateAssetsGenTs` produces deterministic, lexicographically sorted TypeScript output for assets, scenes, and scripts.
- [ ] `importAsset` copies the file, registers a UUIDv4 + derived key in `manifest.assets`, and writes updated `assets.gen.ts`.
- [ ] **v0.3 Exit Criterion 2:** `renameOrMoveAsset` moves the file on disk, updates `manifest.assets[id].path` (and optional `key`), regenerates `assets.gen.ts`, and leaves all `SceneDocument`s completely untouched and unmodified.
- [ ] `findAssetReferences` discovers references across `EntitySprite`, `EntityTilingSprite`, `EntityText`, `SoundBasic`, and attached scripts.
- [ ] `deleteAsset(..., { force: false })` refuses deletion when references exist and returns the exact reference list; `deleteAsset(..., { force: true })` deletes the asset while preserving referencing scene nodes.
- [ ] Rejects invalid identifier segments and prefix-conflicting keys.
