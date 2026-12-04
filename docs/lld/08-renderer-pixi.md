# LLD: `@tripleu/renderer-pixi` (`AssetRenderManager`)

- **Package:** `@tripleu/renderer-pixi`
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md), [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`06-render-snapshot.md`](06-render-snapshot.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)

---

## 1. Purpose
`@tripleu/renderer-pixi` is the stateless PixiJS v8 presentation layer that consumes immutable `RenderSnapshot`s from `@tripleu/runtime`. It handles `prev` → `curr` tick interpolation, world-space camera projection, screen-space UI layering, `Sprite` / `NineSliceSprite` / `TilingSprite` / `Text` / `BitmapText` reconciliation, asset preloading from `.u3proj`, and responsive viewport scaling with DPR support.

## 2. Public API Signatures

```ts
// packages/renderer-pixi/src/interpolation.ts
// Pure math & layout helpers — zero PixiJS/DOM dependencies, unit-testable in Node.

import type {
  RenderCamera,
  RenderItem,
  ViewportConfig,
} from "@tripleu/runtime";

export interface ViewportLayout {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly dpr: number;
}

export function lerp(a: number, b: number, t: number): number;

/** Shortest-arc angular interpolation in radians. */
export function lerpAngle(a: number, b: number, t: number): number;

/** Per-channel 0xRRGGBB linear color interpolation. */
export function lerpColor(a: number, b: number, t: number): number;

/** Interpolates camera x, y, zoom, and rotation (shortest-arc). */
export function interpolateCamera(
  prev: RenderCamera | null,
  curr: RenderCamera,
  alpha: number,
): RenderCamera;

/**
 * Interpolates continuous fields between `prev` and `curr` when both exist and
 * share the same `kind` and `space`. Discrete fields always come from `curr`.
 */
export function interpolateRenderItem(
  prev: RenderItem | undefined,
  curr: RenderItem,
  alpha: number,
): RenderItem;

/**
 * Computes stage scale and offset for `"letterbox"`, `"stretch"`, or `"integer"`
 * scale modes given a container CSS size and devicePixelRatio.
 */
export function computeViewportLayout(
  viewport: ViewportConfig,
  containerWidth: number,
  containerHeight: number,
  dpr?: number,
): ViewportLayout;

/**
 * Converts client/container-local CSS coordinates into logical viewport space.
 */
export function containerToViewport(
  localX: number,
  localY: number,
  layout: ViewportLayout,
): { readonly x: number; readonly y: number };
```

```ts
// packages/renderer-pixi/src/AssetRenderManager.ts

import type {
  ProjectManifest,
  RenderSnapshot,
  ViewportConfig,
} from "@tripleu/runtime";
import type { ViewportLayout } from "./interpolation.js";

export interface AssetRenderManagerOptions {
  /** Mount element (or existing HTMLCanvasElement) for PixiJS v8 Application. */
  readonly container: HTMLElement;
  readonly viewport: ViewportConfig;
  /** Optional canvas background color (0xRRGGBB, default 0x000000). */
  readonly backgroundColor?: number;
  /** Optional DPR cap (default: window.devicePixelRatio || 1). */
  readonly maxDpr?: number;
  /** Optional URL resolver for manifest asset paths (default: `${baseUrl}/${entry.path}`). */
  readonly resolveAssetUrl?: (assetId: string, relativePath: string) => string;
}

export class AssetRenderManager {
  readonly viewport: ViewportConfig;

  constructor(options: AssetRenderManagerOptions);

  /** Initializes PixiJS v8 Application and attaches its canvas to `container`. */
  init(): Promise<void>;

  /**
   * Preloads all `"texture"`, `"font"`, and `"bitmapFont"` assets declared in
   * `manifest.assets` via PixiJS `Assets.load`.
   */
  loadAssets(manifest: ProjectManifest, baseUrl?: string): Promise<void>;

  /** Returns the currently active HTMLCanvasElement (throws if not initialized). */
  getCanvas(): HTMLCanvasElement;

  /** Returns the latest computed ViewportLayout. */
  getLayout(): ViewportLayout;

  /**
   * Reconciles the PixiJS scene graph against `(prev, curr, alpha)`.
   * Interpolates continuous fields using clamped `alpha` in `[0, 1]`.
   */
  render(
    prev: RenderSnapshot | null,
    curr: RenderSnapshot,
    alpha: number,
  ): void;

  /**
   * Recomputes canvas sizing and stage transform for the given container CSS
   * dimensions and devicePixelRatio.
   */
  resize(containerWidth: number, containerHeight: number, dpr?: number): ViewportLayout;

  /**
   * Maps browser client coordinates (e.g. `PointerEvent.clientX/Y`) into logical
   * viewport coordinates suitable for `InputManager.pushPointer()`.
   */
  clientToViewport(clientX: number, clientY: number): { readonly x: number; readonly y: number };

  /** Destroys all managed PixiJS display objects, cached textures, and the Application. */
  dispose(): void;
}
```

## 3. Data Structures & State
- **Root stage hierarchy:**
  - `stageRoot: PIXI.Container` (receives `ViewportLayout` scale + offset)
    - `worldLayer: PIXI.Container` (receives interpolated `RenderCamera` transform: positioned at `(viewport.width / 2, viewport.height / 2)`, scaled by `camera.zoom`, rotated by `-camera.rotation`, pivoted at `(camera.x, camera.y)`)
    - `screenLayer: PIXI.Container` (untransformed logical `[0..viewport.width, 0..viewport.height]` UI overlay, always drawn on top of `worldLayer`)
- **Display object pool / reconciliation map:**
  - `objects: Map<string, ManagedObject>` keyed by `entityId`, storing:
    - `kind: RenderItem["kind"]`
    - `mode?: TextMode` (for `text` items, to recreate if switching `"standard"` ↔ `"bitmap"`)
    - `hasNineSlice: boolean` (for `sprite` items, to recreate if switching `Sprite` ↔ `NineSliceSprite`)
    - `displayObject: PIXI.Sprite | PIXI.NineSliceSprite | PIXI.TilingSprite | PIXI.Text | PIXI.BitmapText`
    - `space: "world" | "screen"`
    - `assetId?: string`
    - `lastFrameRectKey?: string`
- **Asset registry cache:**
  - `textures: Map<string, PIXI.Texture>` keyed by manifest `assetId`.
  - `subTextures: Map<string, PIXI.Texture>` keyed by `${assetId}:${x},${y},${w},${h}` for `anim.frameRect` slicing (disposed on `dispose()`).
  - `fontFamilies: Map<string, string>` mapping `fontAssetId` → loaded CSS/Bitmap font family name.
- **Previous-item index:** Built transiently per `render()` call (`Map<string, RenderItem>` from `prev.items`) so lookup is `O(1)` per item.

## 4. Invariants
1. **Strict decoupling:** `@tripleu/renderer-pixi` never imports or holds references to runtime `Node` / `Scene` / `Engine` instances and never mutates `RenderSnapshot` or `RenderItem` objects.
2. **Interpolation boundary:**
   - Continuous fields interpolated between `prev` and `curr` (when `prev` has the same `entityId`, `kind`, and `space`): `x`, `y`, `rotation` (shortest-arc), `scaleX`, `scaleY`, `skewX`, `skewY`, `pivotX`, `pivotY`, `alpha`, `tint` (per-channel RGB), and `tilePositionX/Y`, `tileScaleX/Y`, `tileRotation` on `tilingSprite`.
   - Discrete fields always taken from `curr`: `kind`, `assetId`, `text`, `mode`, `fontAssetId`, `style`, `nineSlice`, `anim.frameRect`, `visible`, `space`, `anchorX`, `anchorY`, `width`, `height`.
   - `alpha` is clamped to `[0, 1]`.
3. **Deterministic draw order:** Within `worldLayer` and `screenLayer`, child order matches the exact order of `curr.items` (which `SnapshotBuilder` already sorted by `space`, `zIndex`, and DFS traversal order).
4. **Pixel art crispness:** When `viewport.pixelArt === true`, loaded textures use `"nearest"` scale mode and PixiJS `roundPixels` is enabled.
5. **Viewport scaling modes:**
   - `"letterbox"`: uniform `scale = Math.min(cw / vw, ch / vh)`, centered with black/background bars.
   - `"stretch"`: `scaleX = cw / vw`, `scaleY = ch / vh`, `offset = (0, 0)`.
   - `"integer"`: `scale = Math.max(1, Math.floor(Math.min(cw / vw, ch / vh)))` (falls back to `"letterbox"` if container is smaller than `1x` viewport), centered.
6. **Stale object cleanup:** Any `entityId` present in `objects` but absent from `curr.items` is immediately removed from its parent layer and destroyed (`displayObject.destroy()`).
7. **Idempotent dispose:** Calling `dispose()` more than once is a safe no-op.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `render()`, `getCanvas()`, or `loadAssets()` called before `init()` | `Error` | `"AssetRenderManager must be initialized via init() before use"` |
| `RenderItem` references an `assetId` not loaded in `textures` | `MissingAssetError` | Includes `assetId` and `entityId` |
| `TextRenderItem` with `mode === "bitmap"` references unloaded `fontAssetId` | `MissingAssetError` | Includes `fontAssetId` and `entityId` |
| `resize()` called with non-positive or non-finite dimensions | `RangeError` | `"Container dimensions must be positive finite numbers"` |
| `init()` called after `dispose()` | `Error` | `"Cannot initialize a disposed AssetRenderManager"` |

## 6. Example Usage

```ts
import { Engine, parseProjectManifest, parseSceneDocument } from "@tripleu/runtime";
import { AssetRenderManager } from "@tripleu/renderer-pixi";

const manifest = parseProjectManifest(rawManifest);
const level1 = parseSceneDocument(rawLevel1);

const renderer = new AssetRenderManager({
  container: document.getElementById("game-root")!,
  viewport: manifest.settings.viewport,
  backgroundColor: 0x101820,
});

await renderer.init();
await renderer.loadAssets(manifest, "/assets");

const engine = new Engine({ manifest, scenes: { [level1.id]: level1 }, scripts });
let prevSnap = engine.lastSnapshot;
let currSnap = engine.lastSnapshot;

engine.onSnapshot((snap) => {
  prevSnap = currSnap;
  currSnap = snap;
});

function frame(dtSec: number) {
  engine.advance(dtSec);
  if (currSnap) {
    renderer.render(prevSnap, currSnap, engine.clock.alpha);
  }
}
```

## 7. Non-Goals
- Running the `requestAnimationFrame` loop or stepping `Engine` (host/runner responsibility).
- Filters, masks, blend modes, and video textures (post-v1.0 / v1.1+).
- Scene Editor gizmos, grid overlays, or selection boxes (owned by `apps/editor` in v0.3).
- Frustum culling optimization beyond PixiJS defaults (can be added transparently later if benchmarks require).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/renderer-pixi/src/interpolation.test.ts` (headless Node):
- [ ] `lerp`, `lerpAngle` (including wrapping across `±π`), and `lerpColor` (per-channel RGB) produce exact expected values at `t = 0`, `0.5`, `1`.
- [ ] `interpolateCamera` interpolates `x`, `y`, `zoom`, and shortest-arc `rotation`, and returns `curr` when `prev === null`.
- [ ] `interpolateRenderItem` interpolates continuous fields for `sprite`, `tilingSprite`, and `text`, preserves discrete fields from `curr`, and skips interpolation when `prev` is missing or `kind`/`space` changed.
- [ ] `computeViewportLayout` produces exact scale and offset for `"letterbox"`, `"stretch"`, and `"integer"` modes across desktop/mobile aspect ratios and DPR values.
- [ ] `containerToViewport` round-trips viewport corners accurately under all three scale modes.
- [ ] Invalid dimensions to `computeViewportLayout` throw `RangeError`.
