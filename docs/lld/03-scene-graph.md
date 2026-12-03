# LLD: Scene Graph (`Node`, `Scene`, `Entity`, `EntitySprite`, `EntityTilingSprite`, `EntityText`, `Camera`)

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)

---

## 1. Purpose
Defines the core scene-graph node hierarchy, local-to-world 2D transform composition, `world` vs. `screen` render space inheritance, script attachment containers, and deterministic traversal/destruction semantics.

## 2. Public API Signatures

```ts
// packages/runtime/src/scene/Transform2D.ts

export interface Transform2DData {
  x: number;
  y: number;
  rotation: number; // Radians, clockwise positive
  scaleX: number;
  scaleY: number;
  skewX: number;    // Radians (default 0)
  skewY: number;    // Radians (default 0)
  anchorX: number;  // Normalized 0..1 relative to visual bounds (default 0.5)
  anchorY: number;  // Normalized 0..1 relative to visual bounds (default 0.5)
  pivotX: number;   // Local pixel offset for rotation/scale/skew (default 0)
  pivotY: number;   // Local pixel offset for rotation/scale/skew (default 0)
}

export interface Matrix2D {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

export interface WorldTransform2D {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewX: number;
  readonly skewY: number;
}

export class Transform2D implements Transform2DData {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
  anchorX: number;
  anchorY: number;
  pivotX: number;
  pivotY: number;

  constructor(init?: Partial<Transform2DData>, onMutate?: () => void);
  set(values: Partial<Transform2DData>): void;
}
```

```ts
// packages/runtime/src/scene/Node.ts

export type RenderSpace = "world" | "screen";

export class Node {
  readonly id: string;
  name: string;
  enabled: boolean;

  get parent(): Node | null;
  get children(): readonly Node[];
  get scripts(): readonly Script<any>[];
  get pendingDestroy(): boolean;

  constructor(id: string, name?: string);

  addChild(child: Node): void;
  removeChild(child: Node): boolean;
  addScript(script: Script<any>): void;
  removeScript(script: Script<any>): boolean;

  /** Pre-order depth-first search across this subtree. */
  findById(id: string): Node | null;
  findByName(name: string): Node | null;

  /** Visits this node and enabled descendants in pre-order DFS. */
  traversePreOrder(visitor: (node: Node) => void, includeDisabled?: boolean): void;
}
```

```ts
// packages/runtime/src/scene/Entity.ts

export interface ColliderConfig {
  shape: "box" | "circle";
  width?: number;
  height?: number;
  radius?: number;
  isTrigger: boolean;
  layer: number; // 32-bit bitmask
  mask: number;  // 32-bit bitmask
}

export class Entity extends Node {
  readonly transform: Transform2D;
  zIndex: number;
  visible: boolean;
  /** Optional explicit override; null inherits from nearest Entity ancestor (default "world"). */
  space: RenderSpace | null;
  collider: ColliderConfig | null;

  getResolvedSpace(): RenderSpace;
  getWorldMatrix(): Matrix2D;
  getWorldTransform(): WorldTransform2D;
  markTransformDirty(): void;
}
```

```ts
// packages/runtime/src/scene/EntitySprite.ts

export interface NineSliceConfig {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export class EntitySprite extends Entity {
  assetId: string;
  tint: number;  // 0xRRGGBB (default 0xffffff)
  alpha: number; // 0..1 (default 1)
  nineSlice: NineSliceConfig | null;
}
```

```ts
// packages/runtime/src/scene/EntityTilingSprite.ts

export class EntityTilingSprite extends Entity {
  assetId: string;
  width: number;         // > 0
  height: number;        // > 0
  tilePositionX: number; // default 0
  tilePositionY: number; // default 0
  tileScaleX: number;    // default 1
  tileScaleY: number;    // default 1
  tileRotation: number;  // radians, default 0
  tint: number;          // 0xRRGGBB (default 0xffffff)
  alpha: number;         // 0..1 (default 1)
}
```

```ts
// packages/runtime/src/scene/EntityText.ts

export type TextMode = "standard" | "bitmap";

export interface TextStyleConfig {
  fontFamily?: string;
  fontSize: number;
  fill: number;          // 0xRRGGBB
  align?: "left" | "center" | "right";
  wordWrapWidth?: number;
  lineHeight?: number;
  letterSpacing?: number;
  stroke?: number;
  strokeWidth?: number;
}

export class EntityText extends Entity {
  text: string;
  mode: TextMode;        // default "standard"
  fontAssetId: string | null;
  style: TextStyleConfig;
  tint: number;          // 0xRRGGBB (default 0xffffff)
  alpha: number;         // 0..1 (default 1)
}
```

```ts
// packages/runtime/src/scene/Camera.ts

export class Camera extends Entity {
  zoom: number;    // > 0, default 1
  active: boolean; // default true
}
```

```ts
// packages/runtime/src/scene/Scene.ts

export class Scene extends Node {
  /** Returns the first enabled, active Camera found in pre-order DFS, or null. */
  getActiveCamera(): Camera | null;
}
```

## 3. Data Structures & State
- **Parent/Child links:** Each `Node` holds `_parent: Node | null` and `_children: Node[]` (insertion order preserved).
- **World Transform Cache:** Each `Entity` caches `_worldTransform: WorldTransform2D` and `_worldDirty: boolean`. Mutating any property on `entity.transform` or reparenting calls `markTransformDirty()`, which marks `this` and all descendant `Entity` nodes dirty.
- **2D Affine World Composition Formula (matches PixiJS `Matrix`):**
  - Local matrix from `(x, y, rotation, scaleX, scaleY, skewX, skewY, pivotX, pivotY)`:
    - `a = Math.cos(rotation + skewY) * scaleX`
    - `b = Math.sin(rotation + skewY) * scaleX`
    - `c = -Math.sin(rotation - skewX) * scaleY`
    - `d = Math.cos(rotation - skewX) * scaleY`
    - `tx = x - (pivotX * a + pivotY * c)`
    - `ty = y - (pivotX * b + pivotY * d)`
  - World matrix: `W = P × L` (standard 2D affine multiplication), decomposed back to `WorldTransform2D` (`x, y, rotation, scaleX, scaleY, skewX, skewY`) for `RenderSnapshot` interpolation.
- **Dynamic ID Generator (`IdGenerator`):** Owned by the runtime world (`nextDynamicId()` → `"dyn_1"`, `"dyn_2"`, …). Never uses `crypto.randomUUID()`.

## 4. Invariants
1. **Acyclic tree:** `addChild(child)` rejects adding an ancestor or self as a child (throws `HierarchyCycleError`). Reparenting automatically removes `child` from its previous parent first.
2. **Deterministic traversal:** `traversePreOrder` always visits parent before children, and children strictly in `_children` insertion order.
3. **Space inheritance:** If `entity.space` is `null`, it walks up `parent` to the nearest `Entity` with a non-null `space`; if none exists, resolves to `"world"`.
4. **Disabled subtrees:** When `node.enabled === false`, neither `node` nor any of its descendants receive `onTick` calls.
5. **Visibility inheritance:** A sprite is emitted in `RenderSnapshot` only if `this.visible === true` AND every ancestor `Entity` has `visible === true` (and `enabled === true`).
6. **Camera zoom invariant:** `zoom` must be finite and `> 0`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `addChild` creates a cycle (self or ancestor) | `HierarchyCycleError` | Includes parent ID and child ID |
| `Camera.zoom <= 0 \|\| !Number.isFinite(zoom)` | `RangeError` | `"Camera zoom must be > 0"` |
| `EntitySprite.alpha` outside `[0, 1]` | `RangeError` | `"alpha must be in [0, 1]"` |

## 6. Example Usage

```ts
const scene = new Scene("root", "Level1");
const uiPanel = new Entity("hud_root", "HUD");
uiPanel.space = "screen";
uiPanel.transform.set({ x: 100, y: 600 });

const portrait = new EntitySprite("portrait", "HeroPortrait", "3f0c4d2e-...");
portrait.transform.set({ x: 20, y: -10 }); // Local offset from HUD
uiPanel.addChild(portrait);
scene.addChild(uiPanel);

// portrait.getResolvedSpace() === "screen"
// portrait.getWorldTransform() === { x: 120, y: 590, rotation: 0, scaleX: 1, scaleY: 1 }
```

## 7. Non-Goals
- Rendering or PixiJS display object management (handled by `@tripleu/renderer-pixi`).
- 3D transforms (2D affine TRS + skew + pivot only in v1.0).
- Physics simulation (handled by `PhysicsAdapter`).

## 8. Acceptance Tests (Vitest)
Colocated in `Node.test.ts` and `Transform2D.test.ts`:
- [ ] `addChild` / `removeChild` maintain bidirectional `parent` / `children` links; reparenting detaches from old parent.
- [ ] Adding a node to itself or its own descendant throws `HierarchyCycleError`.
- [ ] `traversePreOrder` visits parent before children in exact insertion order and skips disabled subtrees when `includeDisabled` is false.
- [ ] Nested `Entity` world transforms compose translation, rotation (90° clockwise check in `+Y` down), scale, skew, and pivot accurately via `Matrix2D`.
- [ ] `EntityTilingSprite` and `EntityText` (`standard` & `bitmap`) validate bounds (`width > 0`, `height > 0`, `alpha ∈ [0, 1]`) and inherit `space` / visibility identically to `EntitySprite`.
- [ ] Mutating parent `transform` invalidates cached world transforms on all descendant entities.
- [ ] `getResolvedSpace()` inherits `"screen"` from parent `Entity` and defaults to `"world"`.
- [ ] `Scene.getActiveCamera()` returns the first enabled active `Camera` in pre-order DFS.
