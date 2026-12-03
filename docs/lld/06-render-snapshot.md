# LLD: `RenderSnapshot` Producer (`SnapshotBuilder`)

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)

---

## 1. Purpose
`SnapshotBuilder` executes Phase 8 (Snapshot Emission) at the end of every tick, producing an immutable, flat, deterministically sorted `RenderSnapshot` from the active `Scene`. It is the sole data seam between `@tripleu/runtime` and `@tripleu/renderer-pixi`.

## 2. Public API Signatures

```ts
// packages/runtime/src/render/SnapshotBuilder.ts

export interface ViewportConfig {
  readonly width: number;
  readonly height: number;
  readonly scaleMode: "letterbox" | "stretch" | "integer";
  readonly pixelArt: boolean;
}

export interface RenderAnimState {
  readonly clip: string;
  readonly frame: number;
  readonly frameRect: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

export interface RenderItemBase {
  readonly entityId: string;
  readonly space: RenderSpace;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewX: number;
  readonly skewY: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly zIndex: number;
  readonly alpha: number;
  readonly tint: number;
  readonly visible: boolean;
}

export interface SpriteRenderItem extends RenderItemBase {
  readonly kind: "sprite";
  readonly assetId: string;
  readonly nineSlice?: Readonly<NineSliceConfig>;
  readonly anim?: RenderAnimState;
}

export interface TilingSpriteRenderItem extends RenderItemBase {
  readonly kind: "tilingSprite";
  readonly assetId: string;
  readonly width: number;
  readonly height: number;
  readonly tilePositionX: number;
  readonly tilePositionY: number;
  readonly tileScaleX: number;
  readonly tileScaleY: number;
  readonly tileRotation: number;
}

export interface TextRenderItem extends RenderItemBase {
  readonly kind: "text";
  readonly text: string;
  readonly mode: TextMode;
  readonly fontAssetId?: string;
  readonly style: Readonly<TextStyleConfig>;
}

export type RenderItem = SpriteRenderItem | TilingSpriteRenderItem | TextRenderItem;

export interface RenderCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation: number;
}

export interface RenderSnapshot {
  readonly tick: number;
  readonly camera: RenderCamera;
  readonly viewport: ViewportConfig;
  readonly items: readonly RenderItem[];
}

export class SnapshotBuilder {
  constructor(viewport: ViewportConfig);

  /** Updates viewport config (e.g., if changed in Project Details). */
  setViewport(viewport: ViewportConfig): void;

  /**
   * Traverses `scene` in pre-order DFS, composes world transforms, resolves the
   * active Camera, sorts items deterministically, and returns a frozen RenderSnapshot.
   */
  build(scene: Scene, tick: number): RenderSnapshot;
}
```

## 3. Data Structures & State
- Stateless per call except for `viewport: ViewportConfig`.
- Collects `(item, traversalOrder)` tuples during DFS so sort tie-breaking is guaranteed independent of JS engine sort stability details (even though ES2019+ `Array.prototype.sort` is stable, explicit `traversalOrder` makes the invariant self-documenting).

## 4. Invariants
1. **Immutability:** The returned `RenderSnapshot`, `camera`, `viewport`, `items` array, and each `RenderItem` are frozen via `Object.freeze` (or shallow-immutable plain objects with no references to live `Node`/`Transform2D` instances).
2. **Visibility & enabled culling:** A node subtree is skipped if `node.enabled === false` or `node.pendingDestroy === true`. An `Entity` subtree is skipped for rendering if `entity.visible === false`.
3. **Deterministic sort order:**
   - Primary: `space` (`"world"` before `"screen"`).
   - Secondary: `zIndex` ascending (`a.zIndex - b.zIndex`).
   - Tertiary: `traversalOrder` ascending (pre-order DFS index).
4. **Camera resolution:** Uses `scene.getActiveCamera()` world transform + `zoom`; if `null`, defaults to `{ x: viewport.width / 2, y: viewport.height / 2, zoom: 1, rotation: 0 }`.
5. **Replay diffability:** `JSON.stringify(snapshot)` produces byte-identical output for identical simulation states across runs and render frame rates.
6. **Zero Pixi/DOM imports:** Pure TypeScript data transformation only.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `viewport.width <= 0 \|\| viewport.height <= 0` | `RangeError` | `"Viewport dimensions must be positive finite numbers"` |
| `EntitySprite` or `EntityTilingSprite` has empty `assetId` | Throws `MissingAssetError` | Fail loud during snapshot build rather than emitting broken item |
| `EntityText` with `mode === "bitmap"` has no `fontAssetId` | Throws `MissingAssetError` | BitmapText requires a registered `"bitmapFont"` asset UUID |

## 6. Example Usage

```ts
const builder = new SnapshotBuilder({
  width: 1280,
  height: 720,
  scaleMode: "letterbox",
  pixelArt: false,
});

const snap = builder.build(scene, tick);
renderer.render(prevSnap, snap, clock.alpha);
```

## 7. Non-Goals
- Frame interpolation (performed by `@tripleu/renderer-pixi` using `prevSnap`, `currSnap`, and `alpha`).
- Frustum culling or texture loading (renderer responsibility).
- Filters, masks, blend modes, and video textures (deferred to post-v1.0 / v1.1+).

## 8. Acceptance Tests (Vitest)
Colocated in `SnapshotBuilder.test.ts`:
- [ ] Emits discriminated `RenderItem`s (`kind: "sprite" | "tilingSprite" | "text"`) with world-space composed transforms (including `skew` and `pivot`) for nested hierarchies.
- [ ] Sorts `"world"` items before `"screen"` items, then by `zIndex` asc, then by DFS traversal order on ties.
- [ ] Excludes disabled (`enabled = false`), hidden (`visible = false`, including children of hidden parents), and `pendingDestroy` nodes.
- [ ] Resolves active `Camera` world transform + zoom, and falls back to viewport center when no active camera exists.
- [ ] Mutating `Entity.transform` after `build()` does not alter the previously emitted `RenderSnapshot`.
- [ ] Produces byte-identical `JSON.stringify(snapshot)` across repeated builds of identical scenes.
