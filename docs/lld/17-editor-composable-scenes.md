# LLD: Editor Composable Scenes (Drag-to-Instance, Cycle Prevention, Override Indicators & Revert UX)

- **Package / App:** `apps/editor` (Tauri v2 + React + TypeScript + Ant Design)
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)
- **Depends On:** [`12-editor-shell-and-document.md`](12-editor-shell-and-document.md), [`13-editor-file-manager-and-assets-gen.md`](13-editor-file-manager-and-assets-gen.md), [`14-editor-scene-viewport-and-inspector.md`](14-editor-scene-viewport-and-inspector.md), [`16-scene-instance-runtime.md`](16-scene-instance-runtime.md)

---

## 1. Purpose
Implements full Editor authoring for composable scenes in `apps/editor`: creating and switching between `.u3scene.json` scenes, dragging a scene onto the Viewport or Hierarchy to create a `SceneInstance` (with proactive cycle prevention), projecting expanded `SceneInstance` subtrees into Edit Mode via `DocumentSnapshotProjector`, inspecting instanced child nodes, visually indicating overridden properties, and providing undoable one-click revert (per-field, per-node, or full-instance).

## 2. Public API Signatures

```ts
// apps/editor/src/core/scene-instance-editor.ts
// Pure Node-testable services & EditorCommand factories (zero React/DOM imports).

import type {
  SceneDocument,
  SerializedNode,
  Transform2DData,
} from "@tripleu/runtime";
import type { EditorCommand } from "./EditorDocument.js";

/** Selection target in Scene Editor: either a local node or a virtual node inside a SceneInstance. */
export type SceneSelection =
  | { readonly kind: "node"; readonly nodeId: string }
  | {
      readonly kind: "instanceChild";
      readonly instanceNodeId: string;
      /** Relative path inside the instanced scene: `"root"`, `"root/face"`, etc. */
      readonly relativePath: string;
    };

export interface InstanceChildInspection {
  readonly instanceNodeId: string;
  readonly sourceSceneId: string;
  readonly sourceSceneName: string | null;
  readonly relativePath: string;
  /** Expanded base node from the source scene BEFORE this instance's overrides. */
  readonly baseNode: SerializedNode | null;
  /** Effective node AFTER applying this instance's overrides. */
  readonly effectiveNode: SerializedNode | null;
  /**
   * Flat set of overridden field paths on this relativePath, e.g.:
   * `"name"`, `"enabled"`, `"visible"`, `"space"`, `"zIndex"`, `"tint"`, `"alpha"`,
   * `"transform.x"`, `"transform.y"`, `"scripts.<scriptId>.props.<propKey>"`.
   */
  readonly overriddenFields: ReadonlySet<string>;
  /** Override keys on the SceneInstance that no longer match any node in the source scene. */
  readonly staleOverridePaths: readonly string[];
  /** Non-null if the source scene UUID is missing from EditorDocument. */
  readonly missingSceneId: string | null;
  /** Non-null if expanding the source scene forms a cycle. */
  readonly cycle: readonly string[] | null;
}

/**
 * Checks whether instancing `sourceSceneId` inside `hostSceneId` would create a cycle.
 * Delegates to `@tripleu/runtime`'s `findSceneInstanceCycle`.
 * Returns the ordered UUID cycle chain or `null` when safe.
 */
export function wouldCreateSceneCycle(
  hostSceneId: string,
  sourceSceneId: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): readonly string[] | null;

/**
 * Computes the base node, effective node, overridden field set, and diagnostics
 * for inspecting a `SceneInstance` root (`"root"`) or descendant (`"root/..."`).
 */
export function resolveInstanceInspection(
  hostScene: SceneDocument,
  instanceNodeId: string,
  relativePath: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): InstanceChildInspection;

/**
 * Computes the flat set of overridden field paths present in a single
 * override patch object (used by Inspector badges & revert controls).
 */
export function listOverriddenFields(
  overridePatch: Partial<SerializedNode> | undefined,
): ReadonlySet<string>;

/**
 * Undoable command that adds a `SceneInstance` node under `parentId`.
 * Validates cycle freedom against `state.scenes` on `apply()`, throwing
 * `CyclicSceneInstanceError` if adding the instance would create a cycle.
 */
export function createAddSceneInstanceCommand(
  sceneId: string,
  parentId: string,
  instanceNode: SerializedNode,
  insertIndex?: number,
): EditorCommand;

/**
 * Undoable command that merges `patch` into `instanceNode.overrides[relativePath]`.
 * Deep-merges `transform`, `style`, `collider`, and `scripts[].props` (by `scriptId`).
 */
export function createSetInstanceOverrideCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath: string,
  patch: Partial<SerializedNode>,
  label?: string,
): EditorCommand;

/**
 * Undoable command that reverts a single overridden field (e.g. `"space"`,
 * `"transform.x"`, `"scripts.<scriptId>.props.speed"`) on `relativePath`,
 * pruning empty parent objects (`transform`, `overrides[relativePath]`, `overrides`).
 */
export function createRevertOverrideFieldCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath: string,
  fieldPath: string,
): EditorCommand;

/**
 * Undoable command that reverts all overrides for a specific `relativePath`,
 * or all overrides on the entire `SceneInstance` when `relativePath` is omitted.
 */
export function createRevertAllOverridesCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath?: string,
): EditorCommand;

/**
 * Undoable command that removes any override keys in `instanceNode.overrides`
 * that no longer match a node in the source scene.
 */
export function createPruneStaleOverridesCommand(
  sceneId: string,
  instanceNodeId: string,
): EditorCommand;

/**
 * Undoable command that creates a new empty `.u3scene.json` in EditorDocument,
 * registers its UUID in `manifest.scenes`, and marks manifest + scene dirty.
 */
export function createNewSceneCommand(options: {
  readonly sceneId: string;
  readonly name: string;
  readonly key: string;
  readonly relPath: string;
}): EditorCommand;
```

```ts
// apps/editor/src/core/DocumentSnapshotProjector.ts (v0.4 additions)

export interface CyclicInstanceWarning {
  readonly nodeId: string;
  readonly cycle: readonly string[];
}

export interface ProjectSceneOptions {
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  /** All project scenes, used to expand SceneInstance nodes in Edit Mode. */
  readonly scenes?: Readonly<Record<string, SceneDocument>>;
  readonly editorCamera?: EditorCameraOverride;
}

export interface ProjectedSceneResult {
  readonly snapshot: RenderSnapshot;
  readonly missingAssetNodeIds: readonly string[];
  /** SceneInstance node IDs whose `instanceOf` scene UUID is missing. */
  readonly missingSceneInstanceNodeIds: readonly string[];
  /** SceneInstance nodes that could not be expanded due to a circular reference. */
  readonly cyclicSceneInstances: readonly CyclicInstanceWarning[];
}
```

```ts
// apps/editor/src/components/FileManagerPanel.tsx (v0.4 additions)

/** HTML5 Drag-and-Drop MIME type for dragging a `.u3scene.json` into Viewport or Hierarchy. */
export const SCENE_DRAG_MIME = "application/x-tripleu-scene";
// Payload JSON: { sceneId: string; key: string; path: string }
```

## 3. Data Structures & State
- **Edit-Mode Projection (`DocumentSnapshotProjector`):**
  - When `visit()` encounters `node.type === "SceneInstance"`:
    1. If `options.scenes` is provided, calls `@tripleu/runtime`'s `expandSceneInstance(node, { resolveScene: (id) => scenes[id], activeSceneStack: [scene.id], strictOverrides: false, strictMissingScene: false })`.
    2. Catches `CyclicSceneInstanceError` → records `{ nodeId: node.id, cycle: err.cycle }` in `cyclicSceneInstances` and skips expanding the broken instance (never crashes Edit Mode).
    3. If `result.missingSceneId !== null` → records `node.id` in `missingSceneInstanceNodeIds` and skips expanding.
    4. Otherwise traverses `result.root` with the current `parentMatrix` and `inheritedSpace` so all instanced sprites/tiling-sprites/text render in the exact same position, `space`, and `zIndex` as Play-in-Editor.
- **Hierarchy Tree (`HierarchyPanel`):**
  - Displays `SceneInstance` nodes with a distinct icon (`DeploymentUnitOutlined`), a subtle source-scene tag (e.g., `→ HeroPortrait`), an override-count badge when `Object.keys(node.overrides ?? {}).length > 0`, and warning tags when missing or cyclic.
  - Expands `SceneInstance` nodes into **virtual child rows** keyed deterministically as `inst::${instanceNode.id}::${relativePath}` (never colliding with local node IDs).
  - Virtual child rows:
    - Are selectable (`SceneSelection` of kind `"instanceChild"`),
    - Show an accent override dot when `overrides[relativePath]` has any overridden keys,
    - Cannot be deleted, reparented, or have new local children dropped onto them (structure is owned by the source scene).
  - Supports HTML5 drop of `SCENE_DRAG_MIME` onto any non-virtual node in the Hierarchy tree: runs `wouldCreateSceneCycle(activeSceneId, droppedSceneId, scenes)`; if cyclic, displays an Ant Design `notification.error` with the readable scene-name cycle chain and rejects the drop; otherwise executes `createAddSceneInstanceCommand`.
  - Respects and updates `node.editor.collapsed` when collapsing/expanding a `SceneInstance` node.
- **Viewport Drag-and-Drop & Gizmos (`SceneViewport`):**
  - Accepts `SCENE_DRAG_MIME` drops on the canvas: converts client pointer `(x, y)` to world `(worldX, worldY)` (snapping to `gridSize` if `gridSnap` is enabled), validates `wouldCreateSceneCycle`, and creates a `SceneInstance` with initial `overrides: { root: { transform: { x: worldX, y: worldY } } }`.
  - When a `SceneInstance` (or its `"root"`) is selected, gizmo drags (move/rotate/scale) commit a single undoable `createSetInstanceOverrideCommand(activeSceneId, instanceNodeId, "root", { transform: patch })` on pointer-up.
- **Inspector Override UX (`InspectorPanel`):**
  - When `selection.kind === "instanceChild"` (or when a `SceneInstance` node is selected, which inspects `relativePath = "root"`):
    - Renders a header card showing the source scene name, an **"Open Source Scene"** button (switches `activeSceneId` to `sourceSceneId`), and a **"Revert All Overrides"** button (disabled when `overriddenFields.size === 0`).
    - If `staleOverridePaths.length > 0`, displays a warning Alert listing the stale paths with a one-click **"Prune Stale Overrides"** button (`createPruneStaleOverridesCommand`).
    - If `missingSceneId` or `cycle` is non-null, displays an error Alert with clear context.
    - Every editable field wraps its label in an `OverrideFieldRow` helper:
      - When `overriddenFields.has(fieldPath)` is `true`, renders a high-contrast WCAG AA override indicator (left accent border / filled dot) and an inline one-click **Revert** icon button (`UndoOutlined`) that executes `createRevertOverrideFieldCommand`.
      - All edits dispatch `createSetInstanceOverrideCommand` rather than mutating the source scene.
- **File Manager Scenes Section (`FileManagerPanel`):**
  - Adds a **Scenes** list (from `manifest.scenes`) with a **"New Scene"** modal (`createNewSceneCommand` + `assets.gen.ts` regeneration), **"Open"** action to edit a scene, and draggable items carrying `SCENE_DRAG_MIME`.
  - Reference-checked delete (`findAssetReferences`) already tracks `field: "instanceOf"`, so deleting a scene warns about every parent scene instancing it.

## 4. Invariants
1. **Zero runtime/editor divergence:** `DocumentSnapshotProjector` and `wouldCreateSceneCycle` call `@tripleu/runtime`'s `expandSceneInstance` and `findSceneInstanceCycle` directly — Editor and Runtime always agree on IDs, overrides, and cycles.
2. **Source scene immutability on override edit:** Editing a property on a `SceneInstance` or any of its virtual children only mutates `instanceNode.overrides` in the host scene; it never modifies the source `SceneDocument`.
3. **Minimal serialized JSON on revert:** Reverting the last overridden sub-field of `transform` removes `transform` from `overrides[relativePath]`; reverting the last field of `overrides[relativePath]` removes the `relativePath` key; reverting the last key removes `overrides` from the `SceneInstance` node.
4. **Undo/Redo atomicity:** Creating a `SceneInstance`, setting any override, reverting a single field, reverting all overrides, and pruning stale overrides are all undoable/redoable `EditorCommand`s.
5. **Fail-loud cycle prevention:** Both UI drop handlers and `createAddSceneInstanceCommand.apply()` reject circular scene references; Edit-Mode projection never crashes if a hand-edited JSON file on disk already contains a cycle.
6. **Zero hardcoded UI strings:** All new labels, tooltips, badges, and error messages use `i18n.t(...)` keys defined in `editor-translations/en.json` and `es.json`.

## 5. Error Behavior

| Condition | Error Type / UX | Message / Context |
|---|---|---|
| User drops scene `B` into scene `A` when `B` (transitively) instances `A` | Blocked + `notification.error` (UI) / `CyclicSceneInstanceError` (command) | Shows human-readable cycle chain (e.g. `"Level 1 → Portrait → Level 1"`) |
| `createAddSceneInstanceCommand` called with cyclic `instanceOf` | `CyclicSceneInstanceError` | Ordered scene UUID chain |
| `createSetInstanceOverrideCommand` / `createRevertOverrideFieldCommand` targets a non-`SceneInstance` node | `Error` | Includes `nodeId` and actual `node.type` |
| `SceneInstance` references a deleted/missing scene UUID in Edit Mode | Non-throwing warning | Listed in `missingSceneInstanceNodeIds`; Inspector shows error Alert |
| `SceneInstance` has overrides for a child deleted from source scene | Non-throwing warning | Listed in `staleOverridePaths`; Inspector offers one-click prune |

## 6. Example Usage

```ts
// Check cycle before drop:
const cycle = wouldCreateSceneCycle(level1Id, portraitId, doc.state.scenes);
if (!cycle) {
  doc.execute(
    createAddSceneInstanceCommand(level1Id, "root", {
      id: "hud_portrait",
      type: "SceneInstance",
      name: "HeroPortrait",
      instanceOf: portraitId,
      overrides: {
        root: { space: "screen", transform: { x: 96, y: 624 } },
      },
    }),
  );
}

// Inspect override state & revert a single field:
const info = resolveInstanceInspection(
  doc.state.scenes[level1Id]!,
  "hud_portrait",
  "root",
  doc.state.scenes,
);
// info.overriddenFields.has("transform.x") === true

doc.execute(
  createRevertOverrideFieldCommand(level1Id, "hud_portrait", "root", "transform.x"),
);
```

## 7. Non-Goals
- Editing structural hierarchy (adding/deleting/reparenting children) inside a `SceneInstance` without opening the source scene.
- "Make Local / Unpack Instance" destructive flattening command (may be added post-v0.4 if requested).
- Visual spritesheet animation timeline inside Object Editor (v0.5).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/scene-instance-editor.test.ts` and `apps/editor/src/core/DocumentSnapshotProjector.test.ts`:
- [ ] `wouldCreateSceneCycle` returns `null` for acyclic nesting and diamond DAGs, and returns exact UUID cycle chains for direct (`A -> A`) and indirect (`A -> B -> C -> A`) cycles.
- [ ] `createAddSceneInstanceCommand` adds a `SceneInstance`, supports clean `undo()` / `redo()`, and throws `CyclicSceneInstanceError` on cyclic references.
- [ ] `createSetInstanceOverrideCommand` deep-merges `transform` and `scripts[].props` without mutating the source `SceneDocument`, and reverts cleanly on `undo()`.
- [ ] `resolveInstanceInspection` accurately computes `baseNode`, `effectiveNode`, `overriddenFields` (including nested `transform.*` and `scripts.<id>.props.*`), and `staleOverridePaths`.
- [ ] `createRevertOverrideFieldCommand` reverts a single field, prunes empty `transform` / `overrides[path]` / `overrides` containers, and supports `undo()` / `redo()`.
- [ ] `createRevertAllOverridesCommand` reverts a single `relativePath` or the full `SceneInstance` cleanly with `undo()` / `redo()`.
- [ ] `DocumentSnapshotProjector` projects expanded `SceneInstance` subtrees (including screen-space portraits with overrides) identically to `@tripleu/runtime`'s `SnapshotBuilder`, and records `missingSceneInstanceNodeIds` / `cyclicSceneInstances` without crashing on broken references.
- [ ] `PlaySession` launches a scene containing static `SceneInstance` nodes and a script calling `ctx.scenes.instantiate()` from unsaved in-memory `EditorDocument` state.
