# LLD: Scene Editor (`DocumentSnapshotProjector`, Viewport, Gizmos, Hierarchy & Inspector)

- **Package / App:** `apps/editor`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)

---

## 1. Purpose
Implements the Edit-Mode Scene Editor: a pure `DocumentSnapshotProjector` that translates `EditorDocument`'s `SerializedNode` tree directly into an immutable `RenderSnapshot` for `@tripleu/renderer-pixi` (with zero runtime tick loop and a `missing-texture` placeholder for broken UUIDs), interactive PixiJS viewport with pan/zoom/grid-snap/transform gizmos, scene hierarchy tree operations (all undoable), and the property Inspector.

## 2. Public API Signatures

```ts
// apps/editor/src/core/DocumentSnapshotProjector.ts
// Pure Node-testable projection adapter (zero DOM/Pixi dependencies).

import type {
  ProjectManifest,
  RenderCamera,
  RenderSnapshot,
  SceneDocument,
} from "@tripleu/runtime";

/** Reserved assetId substituted in Edit Mode when a node's asset UUID is missing. */
export const MISSING_TEXTURE_ASSET_ID = "__tripleu_missing_texture__";

export interface EditorCameraOverride {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation?: number;
}

export interface ProjectSceneOptions {
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  /** Optional editor pan/zoom camera override; if omitted, uses active scene Camera or viewport center. */
  readonly editorCamera?: EditorCameraOverride;
}

export interface ProjectedSceneResult {
  readonly snapshot: RenderSnapshot;
  /** Set of node IDs whose assetId or fontAssetId could not be resolved in manifest. */
  readonly missingAssetNodeIds: readonly string[];
}

/**
 * Purely projects a `SceneDocument` into a `RenderSnapshot` using the exact same
 * 2D affine composition (`composeLocalMatrix` / `multiplyMatrix2D` / `decomposeMatrix2D`)
 * and sort order (`space`, `zIndex`, DFS order) as `@tripleu/runtime`'s `SnapshotBuilder`,
 * without instantiating live runtime Nodes or throwing on missing assets.
 */
export function projectSceneToSnapshot(
  options: ProjectSceneOptions,
): ProjectedSceneResult;
```

```ts
// apps/editor/src/core/scene-commands.ts
// Pure undoable EditorCommand factories for Hierarchy & Inspector mutations.

import type { SerializedNode, SerializedScriptBinding, Transform2DData } from "@tripleu/runtime";
import type { EditorCommand } from "./EditorDocument.js";

export function createAddNodeCommand(
  sceneId: string,
  parentId: string,
  node: SerializedNode,
  insertIndex?: number,
): EditorCommand;

export function createDeleteNodeCommand(
  sceneId: string,
  nodeId: string,
): EditorCommand;

export function createReparentNodeCommand(
  sceneId: string,
  nodeId: string,
  newParentId: string,
  insertIndex?: number,
): EditorCommand;

export function createUpdateNodeCommand(
  sceneId: string,
  nodeId: string,
  patch: Partial<SerializedNode>,
  label?: string,
): EditorCommand;

export function createUpdateTransformCommand(
  sceneId: string,
  nodeId: string,
  transformPatch: Partial<Transform2DData>,
): EditorCommand;

export function createAttachScriptCommand(
  sceneId: string,
  nodeId: string,
  binding: SerializedScriptBinding,
): EditorCommand;

export function createDetachScriptCommand(
  sceneId: string,
  nodeId: string,
  scriptIndex: number,
): EditorCommand;

export function snapValue(value: number, gridSize: number): number;
```

```ts
// apps/editor/src/components/SceneViewport.tsx (UI contract)

export type GizmoMode = "select" | "move" | "rotate" | "scale";

export interface SceneViewportProps {
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  readonly selectedNodeId: string | null;
  readonly gizmoMode: GizmoMode;
  readonly gridSnap: boolean;
  readonly gridSize: number;
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onCommitTransform: (nodeId: string, patch: Partial<Transform2DData>) => void;
  readonly onDropAsset: (assetId: string, worldX: number, worldY: number) => void;
}
```

## 3. Data Structures & State
- **`DocumentSnapshotProjector`:**
  - Reuses `@tripleu/runtime`'s pure `composeLocalMatrix`, `multiplyMatrix2D`, and `decomposeMatrix2D` math helpers so Edit-Mode visuals match Play-Mode visuals to the sub-pixel.
  - Substitutes `MISSING_TEXTURE_ASSET_ID` when an `EntitySprite` or `EntityTilingSprite` references an `assetId` missing from `manifest.assets` (or non-`"texture"`), and records `node.id` in `missingAssetNodeIds` so the Inspector/Hierarchy can show a warning badge.
  - `AssetRenderManager` in Edit Mode registers a built-in magenta/black checkerboard `Texture` under `MISSING_TEXTURE_ASSET_ID` at initialization.
- **Edit-Mode Viewport (`SceneViewport`):**
  - Renders `projectSceneToSnapshot(...)` via `AssetRenderManager.render(null, snapshot, 1)` (no interpolation needed in static Edit Mode).
  - Draws an SVG/HTML overlay aligned to the `AssetRenderManager.getLayout()` + `editorCamera` transform for:
    - Viewport boundary rectangle (`0..viewport.width × 0..viewport.height`),
    - Optional background grid lines (`gridSize`),
    - Selection bounding box + move (X/Y/free), rotate (ring handle), and scale (corner handles) gizmos.
  - Dragging a gizmo previews transforms smoothly and commits a single `createUpdateTransformCommand` on pointer-up so undo/redo steps per drag (not per mousemove frame).
  - Supports HTML5 drag-and-drop of `application/x-tripleu-asset` textures: drops at pointer world coordinates and executes `createAddNodeCommand` with a new `EntitySprite`.
- **Hierarchy Panel (`HierarchyPanel`):**
  - Renders Ant Design `Tree` over `scene.root` with node-type icons, visibility/enabled quick toggles, "Add Node" menu (`Entity`, `EntitySprite`, `EntityTilingSprite`, `EntityText`, `Camera`, `CoreSys`, `CoreSysGrid`, `CoreSysGridSeq`, `SoundBasic`), drag-to-reparent (with cycle prevention), rename, and delete.
- **Inspector Panel (`InspectorPanel`):**
  - Displays contextual sections for the selected `SerializedNode`:
    - **General:** `id` (read-only), `name`, `enabled`, `visible`, `space` (`world` / `screen`), `zIndex`.
    - **Transform:** `x`, `y`, `rotation` (degrees in UI, radians in JSON), `scaleX/Y`, `skewX/Y`, `anchorX/Y`, `pivotX/Y`.
    - **Node-specific:** `assetId` selector (sprite/tiling/sound), `tint` color picker, `alpha` slider, `text`/`mode`/`style` (text), `zoom`/`active` (camera), `offsetX/Y`/`cellWidth/Height`/`cols`/`rows`/`orientation` (grid), `busId`/`volume`/`loop`/`autoplay` (sound).
    - **Collider:** toggleable `box` / `circle`, `width`/`height`/`radius`, `isTrigger`, `isStatic`, `layer`, `mask`.
    - **Scripts:** list of attached `{ scriptId, props }`, attach script dropdown, JSON-typed `props` editor, remove button.

## 4. Invariants
1. **No runtime tick loop in Edit Mode:** `SceneViewport` never creates an `Engine` or `TickRateManager`.
2. **Visual parity:** World transforms computed by `DocumentSnapshotProjector` use the exact same affine matrix functions as `@tripleu/runtime`.
3. **Never crash on missing assets in Edit Mode:** Missing asset UUIDs substitute `MISSING_TEXTURE_ASSET_ID` and surface a warning rather than throwing `MissingAssetError`.
4. **Hierarchy cycle safety:** `createReparentNodeCommand` rejects moving a node onto itself, onto any of its descendants, or reparenting the root `Scene` node.
5. **Root protection:** `createDeleteNodeCommand` refuses to delete `scene.root`.
6. **Atomic undo per drag:** Gizmo drags coalesce into one undoable command on pointer release.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `createDeleteNodeCommand` targeting root `Scene` node | `Error` | `"Cannot delete the root Scene node"` |
| `createReparentNodeCommand` creating a cycle or moving root | `HierarchyCycleError` / `Error` | Includes `nodeId` and `newParentId` |
| Command targeting non-existent `sceneId` or `nodeId` | `Error` | Includes missing `sceneId` / `nodeId` |
| `snapValue` with `gridSize <= 0` | `RangeError` | `"Grid snap size must be positive"` |

## 6. Example Usage

```ts
const { snapshot, missingAssetNodeIds } = projectSceneToSnapshot({
  manifest: doc.state.manifest,
  scene: doc.state.scenes[doc.state.activeSceneId]!,
  editorCamera: { x: 640, y: 360, zoom: 1 },
});

renderer.render(null, snapshot, 1);
```

## 7. Non-Goals
- `SceneInstance` child inspection, override indicators, and one-click override revert (v0.4).
- Object Editor spritesheet animation preview & nine-slice visual handles (v0.5).
- Multi-select marquee box (nice-to-have post-v0.3).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/DocumentSnapshotProjector.test.ts` and `apps/editor/src/core/scene-commands.test.ts`:
- [ ] `projectSceneToSnapshot` produces world transforms and item ordering identical to `@tripleu/runtime`'s `SnapshotBuilder` for nested hierarchies (`world` + `screen`, `zIndex`, `skew`, `pivot`).
- [ ] `projectSceneToSnapshot` substitutes `MISSING_TEXTURE_ASSET_ID` and reports `missingAssetNodeIds` instead of throwing when an asset UUID is deleted from the manifest.
- [ ] `createAddNodeCommand`, `createDeleteNodeCommand`, `createReparentNodeCommand`, `createUpdateTransformCommand`, and `createAttachScriptCommand` all apply and revert cleanly through `EditorDocument` undo/redo.
- [ ] `createReparentNodeCommand` throws on cyclic reparenting, and `createDeleteNodeCommand` refuses to delete the root `Scene` node.
- [ ] `snapValue` snaps positive and negative coordinates accurately to `gridSize`.
