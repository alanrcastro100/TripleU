# TripleU v1.0 API Reference

> **Contract Version:** `formatVersion: 1` (Frozen). See [Core Contracts & Schemas](01-contracts.md) for JSON schemas.

---

## 1. `@tripleu/runtime`

Zero-dependency, headless, deterministic 2D simulation kernel. Safe to run in Node.js (Vitest), Web Workers, and browsers.

### `Engine`
Central fixed-timestep simulation host.

```ts
import { Engine, SimplePhysicsAdapter, NullAudioBackend } from "@tripleu/runtime";

const engine = new Engine({
  manifest,
  scenes,
  scripts,
  physicsAdapter: new SimplePhysicsAdapter(),
  audioBackend: new NullAudioBackend(),
});

engine.start();
engine.advanceFrame(dtSec); // Runs 0..maxCatchUpTicks deterministic ticks
const snapshot = engine.getCurrentSnapshot();
```

**8-Phase Deterministic Tick Order (per tick `dt = 1 / tickRate`):**
1. **Input Capture** — Snapshot queued keyboard/mouse/touch events into `InputFrame`.
2. **Timers** — Advance `TimerManager` and fire due deterministic callbacks.
3. **Scripts (`onTick`)** — Pre-order depth-first traversal of enabled nodes.
4. **Transforms & Physics** — Recompute world 2D affine matrices and step `PhysicsAdapter` (`physics:enter` / `stay` / `exit`).
5. **Event Drain** — Flush queued `EventBus` messages (bounded recursion depth).
6. **Animation** — Advance `AnimationSystem` spritesheet clips (`anim:frame`, `anim:finished`) and transform tweens (`tween:finished`).
7. **Audio** — Step `AudioManager` and `SoundComplex` transitions.
8. **Snapshot Build** — Emit immutable `RenderSnapshot` (world & screen layers, camera, sprites, text, nine-slice, anim frame rects).

---

### Scene Graph Nodes

| Class | Base | Key Properties & Methods |
| :--- | :--- | :--- |
| `Node` | — | `id`, `name`, `enabled`, `parent`, `children`, `addChild()`, `removeChild()`, `findById()` |
| `Scene` | `Node` | Root container for a loaded `.u3scene.json` |
| `Entity` | `Node` | `transform: Transform2D`, `worldTransform`, `visible`, `space` (`"world"` \| `"screen"`), `zIndex`, `alpha`, `tint`, `collider?` |
| `EntitySprite` | `Entity` | `assetId`, `spritesheet?`, `clips?`, `defaultClip?`, `nineSlice?` |
| `EntityTilingSprite` | `Entity` | `assetId`, `width`, `height`, `tilePositionX/Y`, `tileScaleX/Y`, `tileRotation` |
| `EntityText` | `Entity` | `text`, `mode` (`"standard"` \| `"bitmap"`), `fontAssetId?`, `style: TextStyleConfig` |
| `Camera` | `Entity` | `zoom`, `active`, world-to-screen projection |
| `CoreSys` | `Node` | Non-visual system node |
| `CoreSysGrid` | `CoreSys` | `offsetX`, `offsetY`, `cellWidth`, `cellHeight`, `cols`, `rows`, `worldToCell()`, `cellToWorld()` |
| `CoreSysGridSeq` | `CoreSysGrid` | `orientation` (`"rowMajor"` \| `"colMajor"`), `indexToCell()`, `cellToIndex()` |
| `SoundBasic` | `Node` | `assetId`, `bus`, `volume`, `loop` |
| `SoundComplex` | `Node` | `bus`, `volume`, `states: Record<string, SoundComplexStateConfig>`, `initialState?` |

---

### `Script<TNode>` & `ScriptContext`

Attach behaviors to any node by subclassing `Script<TNode>`:

```ts
export abstract class Script<TNode extends Node = Node> {
  readonly node: TNode;
  readonly params: Readonly<Record<string, JsonValue>>;

  onAttach?(ctx: ScriptContext): void;
  onReady?(ctx: ScriptContext): void;
  onTick?(dt: number, ctx: ScriptContext): void;
  onDetach?(ctx: ScriptContext): void;
}
```

#### `ScriptContext` Properties

| Property | Interface | Purpose |
| :--- | :--- | :--- |
| `tick` | `number` | Current monotonic simulation tick counter |
| `dt` | `number` | Fixed tick duration (`1 / tickRate` seconds) |
| `rng()` | `() => number` | Seeded `mulberry32` PRNG in `[0, 1)` |
| `events` | `EventApi` | `on(topic, handler)`, `once(topic, handler)`, `emit(topic, payload)` |
| `timers` | `TimerApi` | `after(sec, fn)`, `every(sec, fn)`, `cancel(handle)` |
| `input` | `InputApi` | `isKeyDown(code)`, `wasKeyPressed(code)`, `wasKeyReleased(code)`, `pointers()` |
| `audio` | `AudioApi` | `play(soundId, opts?)`, `stop(soundId)`, `transition(soundId, state, opts?)`, `setBusVolume(bus, vol)` |
| `physics` | `PhysicsApi` | `raycast(origin, dir, maxDist, mask?)`, `queryAABB(minX, minY, maxX, maxY, mask?)`, `setVelocity(entityId, vx, vy)`, `applyImpulse(entityId, ix, iy)` |
| `scenes` | `SceneApi` | `instantiate(sceneId, parent, opts?)`, `loadScene(sceneId)` |
| `storage` | `StorageApi` | `get(key)`, `set(key, value)`, `remove(key)` |
| `platform` | `PlatformApi` | Runtime environment metadata (`isMobile`, `locale`) |

---

### Serialization & Validation

- `parseProjectManifest(json)` → `ProjectManifest` (throws `SchemaValidationError` on invalid schema or unsupported `formatVersion`).
- `parseSceneDocument(json)` → `SceneDocument`.
- `buildSceneFromDocument(doc, ctx)` → `Scene` (expands nested `SceneInstance` nodes, applies relative-path overrides, throws `CyclicSceneInstanceError` on cycles and `InvalidOverridePathError` on bad paths).
- `AnimationSystem`, `computeFrameRect(sheet, frameCol, row)`, `evaluateEasing(easing, t)`.

---

## 2. `@tripleu/renderer-pixi`

PixiJS v8 renderer implementing `RenderSnapshot` consumption with `prev` → `curr` linear/angular interpolation.

```ts
import { AssetRenderManager } from "@tripleu/renderer-pixi";

const renderer = new AssetRenderManager({
  container: document.getElementById("game")!,
  viewport: manifest.settings.viewport,
  backgroundColor: 0x0f172a,
  backgroundAlpha: 1,
});
await renderer.init();
await renderer.loadAssets(manifest, "./");
renderer.render(prevSnapshot, currSnapshot, alpha);
```

- `resize(containerWidth, containerHeight, dpr?)` → `ViewportLayout`
- `setBackground(color, alpha?)` — Live background color & transparency update
- `registerTexture(assetId, texture)` — Direct texture binding (used by Editor & Play-in-Editor)
- `clientToViewport(clientX, clientY)` — Accurate pointer projection across letterbox/stretch/integer scaling
- `dispose()` — Tears down PixiJS `Application` and display objects cleanly

---

## 3. `@tripleu/audio-webaudio`

Web Audio API implementation of `AudioBackend` with per-bus `GainNode` graphs, overflow policies (`reject` / `stealOldest`), crossfades, and automatic iOS/Chrome mobile gesture unlock.

```ts
import { WebAudioBackend } from "@tripleu/audio-webaudio";

const audioBackend = new WebAudioBackend({
  buses: manifest.settings.audio?.buses,
});
```

---

## 4. `@tripleu/physics-rapier`

Optional Rapier 2D WASM rigid-body adapter implementing `PhysicsAdapter`. Only bundled into exports when `manifest.settings.physics.adapter === "rapier"`.

```ts
import { RapierPhysicsAdapter } from "@tripleu/physics-rapier";

const physics = await RapierPhysicsAdapter.create({ gravity: { x: 0, y: 980 } });
```
