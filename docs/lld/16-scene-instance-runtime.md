# LLD: Composable Scenes (`SceneInstance` Loader, Override Resolution & `ctx.scenes.instantiate`)

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)
- **Extends:** [`03-scene-graph.md`](03-scene-graph.md), [`04-script-host.md`](04-script-host.md), [`07-serialization-and-engine.md`](07-serialization-and-engine.md)

---

## 1. Purpose
Implements Godot-style composable scene nesting in `@tripleu/runtime`: recursive expansion of `type: "SceneInstance"` nodes with deterministic prefixed IDs (`${instanceId}/${childId}`), relative-path `overrides` merging (`transform` and script `props` deep-merged), load-time `CyclicSceneInstanceError` detection, and dynamic runtime scene instancing via `ctx.scenes.instantiate()`. Exposes pure expansion and cycle-detection helpers so `apps/editor` shares the exact same semantics without duplicating logic.

## 2. Public API Signatures

```ts
// packages/runtime/src/serialization/errors.ts (additions)

export class InvalidOverridePathError extends Error {
  readonly instanceNodeId: string;
  readonly sourceSceneId: string;
  readonly overridePath: string;
  constructor(instanceNodeId: string, sourceSceneId: string, overridePath: string);
}
```

```ts
// packages/runtime/src/serialization/scene-instance.ts

import type { SceneDocument, SerializedNode } from "./serializers.js";

export type SceneResolver = (sceneId: string) => SceneDocument | undefined;

export interface ExpandSceneInstanceOptions {
  /** Resolves a scene UUID to its validated SceneDocument. */
  readonly resolveScene: SceneResolver;
  /**
   * Active ancestor scene UUID stack for cycle detection.
   * Callers expanding a top-level scene initialize this with `[doc.id]`.
   */
  readonly activeSceneStack?: readonly string[];
  /**
   * When `true` (default in runtime), unknown override paths throw
   * `InvalidOverridePathError`. When `false` (used by Editor projection),
   * unknown paths are recorded in `staleOverridePaths` instead of throwing.
   */
  readonly strictOverrides?: boolean;
  /**
   * When `true` (default in runtime), missing `instanceOf` scene UUIDs throw
   * `MissingAssetError`. When `false` (Editor projection), missing scenes
   * return `missingSceneId` and an empty `Entity` placeholder node.
   */
  readonly strictMissingScene?: boolean;
}

export interface ExpandedSceneInstanceResult {
  /**
   * Fully expanded `SerializedNode` subtree with:
   * - root `type` normalized to `"Entity"` (so `transform`/`space`/`zIndex`/`visible`
   *   overrides apply and propagate to children),
   * - deterministic prefixed IDs (`${instanceNode.id}` for root,
   *   `${instanceNode.id}/${childPath}` for descendants),
   * - nested `SceneInstance` nodes recursively expanded, and
   * - `overrides` merged in inner-to-outer precedence order.
   */
  readonly root: SerializedNode;
  /** Override keys that did not match any node in the expanded source scene. */
  readonly staleOverridePaths: readonly string[];
  /** Non-null only when `strictMissingScene === false` and target scene was absent. */
  readonly missingSceneId: string | null;
}

/**
 * Purely merges an override patch onto a base `SerializedNode`:
 * - Shallow-merges top-level fields (ignoring `id`, `type`, `children`, `instanceOf`, `overrides`).
 * - Deep-merges `transform` (`{ ...base.transform, ...patch.transform }`).
 * - Deep-merges `style` (`{ ...base.style, ...patch.style }`) when present on `EntityText`.
 * - Deep-merges `collider` (`{ ...base.collider, ...patch.collider }`) when present.
 * - Merges `scripts` by `scriptId`: matching bindings merge `props`
 *   (`{ ...baseBinding.props, ...patchBinding.props }`); new `scriptId`s append in order.
 */
export function mergeSerializedNodeOverride(
  base: SerializedNode,
  overridePatch: Partial<SerializedNode>,
): SerializedNode;

/**
 * Expands a single `type: "SceneInstance"` node into a concrete, ID-prefixed
 * `SerializedNode` tree with all nested instances resolved and overrides applied.
 * Throws `CyclicSceneInstanceError` on circular references.
 */
export function expandSceneInstance(
  instanceNode: SerializedNode,
  options: ExpandSceneInstanceOptions,
): ExpandedSceneInstanceResult;

/**
 * Checks whether adding or resolving a `SceneInstance` pointing to `targetSceneId`
 * inside `hostSceneId` would form a cycle across `resolveScene`.
 * Returns the ordered UUID cycle chain (e.g. `["A", "B", "A"]`) or `null` if acyclic.
 */
export function findSceneInstanceCycle(
  hostSceneId: string,
  targetSceneId: string,
  resolveScene: SceneResolver,
): readonly string[] | null;
```

```ts
// packages/runtime/src/serialization/serializers.ts (updates)

export interface SceneBuildContext {
  readonly manifest: ProjectManifest;
  readonly scriptHost: ScriptHost;
  /** Resolves a scene UUID to its validated SceneDocument (required when SceneInstance is present). */
  readonly resolveScene?: (sceneId: string) => SceneDocument | undefined;
  /** @internal Active scene UUID stack propagated across recursive builds. */
  readonly activeSceneStack?: readonly string[];
}

/**
 * Instantiates a live Entity subtree from a SceneDocument for dynamic instancing
 * (`ctx.scenes.instantiate`) without replacing the active top-level Scene.
 */
export function buildSceneInstanceRoot(
  sourceDoc: SceneDocument,
  instanceId: string,
  ctx: SceneBuildContext,
  options?: {
    readonly name?: string;
    readonly overrides?: Readonly<Record<string, Partial<SerializedNode>>>;
  },
): Entity;
```

```ts
// packages/runtime/src/scripting/ScriptContext.ts (updates)

export interface InstantiateSceneOptions {
  /** Target parent node. Defaults to `ctx.scenes.current`. */
  readonly parent?: Node;
  /** Optional explicit root ID; defaults to deterministic monotonic `"dyn_<n>"`. */
  readonly id?: string;
  /** Optional name override for the instanced root Entity. */
  readonly name?: string;
  /** Relative-path overrides (`"root"`, `"root/face"`, `"root/face/eyes"`). */
  readonly overrides?: Readonly<Record<string, Partial<SerializedNode>>>;
}

export interface SceneApi {
  readonly current: Scene;
  findById(id: string): Node | null;
  findByName(name: string): Node | null;
  spawn<T extends Node>(factory: (id: string) => T, parent?: Node): T;
  /**
   * Instantiates a registered `.u3scene.json` into the active scene graph.
   * Returns the instanced root `Entity`. Attached scripts fire `onAttach` -> `onReady`
   * during Phase 2 of the next tick.
   */
  instantiate(sceneId: string, options?: InstantiateSceneOptions): Entity;
  destroy(node: Node): void;
  loadScene(sceneId: string): void;
}
```

## 3. Data Structures & State
- **Expansion Pipeline (Two-Stage Pure Transform → Hydration):**
  1. **Cycle Guard:** Maintain `stack: string[]` of active scene UUIDs. Before expanding `sourceId = instanceNode.instanceOf`, check if `stack.includes(sourceId)`. If so, construct `cycle = [...stack.slice(stack.indexOf(sourceId)), sourceId]` and throw `CyclicSceneInstanceError(cycle)`. Push `sourceId` on entry; pop on exit (`try / finally`).
     - Because `stack` tracks only active ancestors (not a global visited set), **diamond DAGs** (`A -> B`, `A -> C`, `B -> D`, `C -> D`) expand cleanly without false cycle errors.
  2. **Inner-First Recursive Expansion:** Recursively expand any nested `SceneInstance` children inside `sourceDoc.root` before applying `instanceNode.overrides`. This ensures outer overrides compose on top of inner overrides (e.g., Level1 overriding `"root/badge/icon"` overrides Portrait's override on Badge's `"root/icon"`).
  3. **Relative-Path Indexing & Override Application:**
     - During expansion of `sourceDoc.root`, every node has a canonical relative path from the instanced root:
       - The source root itself has path `"root"`.
       - A direct child with local ID `"face"` has path `"root/face"`.
       - A nested child `"eyes"` under `"face"` has path `"root/face/eyes"`.
       - A nested `SceneInstance` child with ID `"badge"` has path `"root/badge"`, and its child `"icon"` has path `"root/badge/icon"`.
     - Look up `instanceNode.overrides[relativePath]` for each node and apply `mergeSerializedNodeOverride(node, patch)`.
     - Track all matched override keys; if `strictOverrides === true` and any key in `instanceNode.overrides` was not matched, throw `InvalidOverridePathError`.
  4. **Root Normalization & Deterministic ID Prefixing:**
     - The instanced source root (`type: "Scene"`) becomes `type: "Entity"` with:
       - `id = instanceNode.id` (e.g. `"hud_portrait"` for static instances or `"dyn_1"` for dynamic `ctx.scenes.instantiate()`),
       - `name = overrides?.root?.name ?? instanceNode.name ?? sourceDoc.root.name`,
       - `enabled = overrides?.root?.enabled ?? instanceNode.enabled ?? sourceDoc.root.enabled`,
       - `transform`, `space`, `zIndex`, `visible` hydrated from the merged root so `space: "screen"` and `transform: { x, y }` inherit cleanly to all descendant `Entity` nodes via existing `Entity.getResolvedSpace()` and `Entity.getWorldMatrix()`.
     - Every descendant node at relative path `"root/<tail>"` receives deterministic ID `${instanceNode.id}/${tail}` (e.g., `"hud_portrait/face"`, `"hud_portrait/face/eyes"`, `"dyn_1/face"`).
  5. **Runtime Hydration & Lifecycle Wiring:**
     - `buildSceneFromDocument` passes `resolveScene` and `activeSceneStack: [doc.id]` into `instantiateNode`.
     - When `instantiateNode` encounters `type === "SceneInstance"`, it calls `expandSceneInstance` and hydrates the expanded `SerializedNode` tree through the standard node-instantiation path (validating asset UUIDs, attaching scripts via `scriptHost.attachScript`, etc.).
     - In `Engine`:
       - `loadScene(sceneId)` supplies `resolveScene: (id) => this.sceneDocs[id]` to `buildSceneFromDocument`.
       - `sceneApi.instantiate(sceneId, options)` looks up `this.sceneDocs[sceneId]` (throwing `MissingAssetError` if absent), allocates `id = options?.id ?? "dyn_" + this.nextDynamicId++`, calls `buildSceneInstanceRoot(...)`, attaches the resulting `Entity` to `options?.parent ?? this._currentScene`, registers all `Entity` nodes in the subtree with `this.physicsAdapter.registerEntity`, starts any `SoundBasic` with `autoplay && enabled` (tracking voice IDs in `autoplayVoiceIds`), and returns the root `Entity`.
       - Scripts attached to any node in the instanced subtree are already queued in `scriptHost.pendingAttach` and will execute `onAttach(ctx)` → `onReady(ctx)` in Phase 2 of the next tick in pre-order DFS attachment order.
       - Destroying an instanced root via `ctx.scenes.destroy(instancedRoot)` marks the entire subtree `pendingDestroy` immediately and cleanly detaches scripts, unsubscribes events/timers, and unregisters physics bodies for all descendants in Phase 7.

## 4. Invariants
1. **Zero external dependencies:** All expansion, override merging, and cycle detection live in pure TypeScript inside `@tripleu/runtime` with zero DOM/Pixi/Tauri imports.
2. **Deterministic IDs & PRNG:** Static instanced nodes always receive `${instanceId}/${relativeTail}`; dynamically instanced nodes always receive `"dyn_<n>"` and `"dyn_<n>/${relativeTail}"`. Per-node `ctx.rng` hashes `(projectSeed, node.id)`, so two instances of the same scene at different IDs receive distinct, deterministic PRNG streams.
3. **Replay determinism:** Two `Engine` runs executing `ctx.scenes.instantiate()` on the same `(seed, InputFrame[])` produce byte-identical `RenderSnapshot` streams.
4. **Immutability of source documents:** `expandSceneInstance` and `mergeSerializedNodeOverride` never mutate input `SceneDocument` or `SerializedNode` objects.
5. **DAG support, strict cycle rejection:** Diamond dependencies (`A -> B -> D` and `A -> C -> D`) succeed; direct (`A -> A`) and indirect (`A -> B -> C -> A`) cycles throw `CyclicSceneInstanceError` with the exact ordered UUID chain.
6. **Override structural safety:** Overrides cannot mutate `id`, `type`, `children`, `instanceOf`, or `overrides` on target nodes (those structural keys are ignored if passed in an override patch, or rejected by schema validation).
7. **Validation:** `parseSceneDocument` validates `SceneInstance.overrides` (if present) as a plain object mapping non-empty string paths (`"root"` or `"root/..."`) to plain objects, throwing `SchemaValidationError` with exact `jsonPath` on malformed input.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| Direct or indirect circular `SceneInstance` chain (`A -> A` or `A -> B -> A`) | `CyclicSceneInstanceError` | `cycle` array with exact ordered UUID chain (e.g. `["A", "B", "A"]`) |
| `SceneInstance.instanceOf` or `ctx.scenes.instantiate(sceneId)` not registered | `MissingAssetError` | Includes missing `sceneId` and referencing node ID / context |
| `overrides` contains a relative path not found in the instanced scene (`strictOverrides: true`) | `InvalidOverridePathError` | Includes `instanceNodeId`, `sourceSceneId`, and invalid `overridePath` |
| Malformed `overrides` map in `.u3scene.json` (non-object, empty key, key not starting with `"root"`) | `SchemaValidationError` | Exact JSON path (e.g. `$.root.children[2].overrides`) |
| `SceneInstance` encountered during `buildSceneFromDocument` without `ctx.resolveScene` | `MissingAssetError` | Includes `instanceOf` scene UUID and note that no scene resolver was provided |
| Asset UUID inside an instanced scene (or overridden via `overrides`) missing from `manifest.assets` | `MissingAssetError` | Includes missing `assetId` and prefixed node ID (e.g. `"hud_portrait/face"`) |

## 6. Example Usage

```ts
// Static SceneInstance in level1.u3scene.json + dynamic instancing from script:
const engine = new Engine({
  manifest,
  scenes: {
    [level1Doc.id]: level1Doc,
    [portraitDoc.id]: portraitDoc,
  },
  scripts: {
    [portraitScriptId]: PortraitBlinkScript,
    [bossScriptId]: BossController,
  },
});

// Static instance "hud_portrait" is expanded on load:
const face = engine.currentScene.findById("hud_portrait/face");

// Inside BossController:
const spawned = ctx.scenes.instantiate(Assets.scenes.characterPortrait, {
  parent: ctx.scenes.current,
  overrides: {
    root: { space: "screen", transform: { x: 96, y: 624 } },
    "root/face": { tint: 0xffcccc },
  },
});
// spawned.id === "dyn_1", child ID === "dyn_1/face", space === "screen"
```

## 7. Non-Goals
- Adding/removing structural child nodes inside a `SceneInstance` via `overrides` (overrides modify properties of existing nodes in the source scene; structural composition uses nested scenes).
- Visual Editor drag-and-drop UX, override badges, and one-click revert (covered in [`17-editor-composable-scenes.md`](17-editor-composable-scenes.md)).
- Spritesheet animation playback inside instanced portraits (v0.5 `AnimationSystem`; in v0.4, script-driven visual changes verify animated portrait behavior).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/serialization/scene-instance.test.ts`, `serializers.test.ts`, and `Engine.test.ts`:
- [ ] **Basic instancing & prefixed IDs:** Static `SceneInstance` expands source scene children with deterministic `${instanceId}/${childId}` IDs and root normalized to `Entity`.
- [ ] **Screen-space inheritance & world transforms:** Setting `overrides.root = { space: "screen", transform: { x: 96, y: 624 } }` propagates `space: "screen"` and composes world transforms for all descendant `EntitySprite` / `EntityText` nodes in `RenderSnapshot`.
- [ ] **Override merging:** Shallow-merges node fields (`tint`, `alpha`, `text`, `visible`), deep-merges `transform` (preserving unoverridden fields like `anchorX`/`scaleX`), and deep-merges `scripts[].props` by `scriptId`.
- [ ] **Multi-level nesting & override precedence:** 3-level nesting (`Level -> Portrait -> Badge`) prefixes IDs (`"hud/badge/icon"`) and lets outer overrides compose on top of inner overrides.
- [ ] **Diamond DAG allowed:** `A -> B -> D` and `A -> C -> D` expands cleanly with distinct prefixed IDs (`"b/d/..."`, `"c/d/..."`) and zero errors.
- [ ] **Cycle detection (direct & indirect):** `A -> A` and `A -> B -> C -> A` throw `CyclicSceneInstanceError` with exact `cycle` chain during `buildSceneFromDocument` and `ctx.scenes.instantiate()`.
- [ ] **Invalid override path & missing scene:** Unknown override path throws `InvalidOverridePathError` (strict mode) or reports `staleOverridePaths` (non-strict mode); missing `instanceOf` UUID throws `MissingAssetError`.
- [ ] **Dynamic `ctx.scenes.instantiate()`:** Spawns reusable portrait scene at runtime with monotonic `dyn_N` ID, registers colliders with `PhysicsAdapter`, fires `onAttach` → `onReady` in Phase 2, and cleans up full subtree on `ctx.scenes.destroy(instancedRoot)` in Phase 7.
- [ ] **Determinism replay test:** Two `Engine` runs instantiating scenes dynamically with identical `(seed, InputFrame[])` produce byte-identical `RenderSnapshot` streams and distinct per-instance `ctx.rng` streams.
